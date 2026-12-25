"""Parse uploads in a separate process that can be killed.

A small hostile file can keep a parser busy for hours, and a thread cannot be
stopped from outside. The child (``parse_worker``) is killed when its time is up.
"""

from __future__ import annotations

import asyncio
import json
import logging
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from app.core.settings import get_settings
from app.services.child_process import run_worker
from app.services.document_parser import (
    TOO_LARGE_MESSAGE,
    UNREADABLE_MESSAGE,
    PageContent,
    ParsedDocument,
)
from app.services.upload_validation import file_extension

logger = logging.getLogger(__name__)

_MAX_PARALLEL_PARSERS = 3

# A pool of its own, so slow documents never block retrieval or deletion.
_parser_threads = ThreadPoolExecutor(_MAX_PARALLEL_PARSERS, thread_name_prefix="parser")


@dataclass
class _TimeBudget:
    """Parser time left for one request, so that slow files cannot hold the pool for long."""

    remaining_s: float


async def parse_batch(files: list[tuple[str, bytes]]) -> list[ParsedDocument]:
    """Extract the text of the uploads in parallel, without blocking the server process."""
    loop = asyncio.get_running_loop()
    budget = _TimeBudget(get_settings().parse_timeout_s)
    return await asyncio.gather(
        *(
            loop.run_in_executor(_parser_threads, _parse_within, budget, name, content)
            for name, content in files
        )
    )


def _parse_within(budget: _TimeBudget, filename: str, content: bytes) -> ParsedDocument:
    if budget.remaining_s <= 0:
        return ParsedDocument(filename=filename, error=TOO_LARGE_MESSAGE)
    started = time.monotonic()
    try:
        return _run_child(filename, content, budget.remaining_s)
    finally:
        budget.remaining_s -= time.monotonic() - started


def _run_child(filename: str, content: bytes, timeout: float) -> ParsedDocument:
    try:
        # The extension was validated on upload.
        output = run_worker(
            "app.services.parse_worker", file_extension(filename), timeout=timeout, stdin=content
        )
        result = json.loads(output)
    except subprocess.TimeoutExpired:
        logger.warning("document parsing stopped after %.0f seconds", timeout)
        return ParsedDocument(filename=filename, error=TOO_LARGE_MESSAGE)
    except (subprocess.CalledProcessError, ValueError) as exc:
        logger.warning("document parser process failed: error=%s", type(exc).__name__)
        return ParsedDocument(filename=filename, error=UNREADABLE_MESSAGE)
    if result["error"]:
        logger.warning("document extraction failed: %s", result["error"])
    return ParsedDocument(
        filename=filename,
        pages=[PageContent(number, text) for number, text in result["pages"]],
        error=result["error"],
    )
