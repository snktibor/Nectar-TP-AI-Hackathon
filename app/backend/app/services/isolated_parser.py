"""Parse uploads in a separate process that can be killed.

A small hostile file can keep a parser busy for hours, and a thread cannot be
stopped from outside. The child (``parse_worker``) is killed when its time is up.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from app.core.settings import BACKEND_ROOT, get_settings
from app.services.document_parser import (
    TOO_LARGE_MESSAGE,
    UNREADABLE_MESSAGE,
    PageContent,
    ParsedDocument,
)
from app.services.upload_validation import file_extension

logger = logging.getLogger(__name__)

_MAX_PARALLEL_PARSERS = 3
_SECRET_NAME_PARTS = ("KEY", "TOKEN", "SECRET", "PASSWORD")

# A pool of its own, so slow documents never block retrieval or deletion.
_parser_threads = ThreadPoolExecutor(_MAX_PARALLEL_PARSERS, thread_name_prefix="parser")


async def parse_isolated(filename: str, content: bytes) -> ParsedDocument:
    """Extract the text of an upload without blocking the server process."""
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_parser_threads, _run_child, filename, content)


def _run_child(filename: str, content: bytes) -> ParsedDocument:
    timeout = get_settings().parse_timeout_s
    try:
        # Fixed command without a shell. The extension was validated on upload.
        completed = subprocess.run(  # noqa: S603
            [sys.executable, "-m", "app.services.parse_worker", file_extension(filename)],
            input=content,
            capture_output=True,
            cwd=BACKEND_ROOT,
            env=_child_environment(),
            timeout=timeout,
            check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        result = json.loads(completed.stdout)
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


def _child_environment() -> dict[str, str]:
    """The parser needs no credentials, so it does not get any."""
    return {
        name: value
        for name, value in os.environ.items()
        if not any(part in name.upper() for part in _SECRET_NAME_PARTS)
    }
