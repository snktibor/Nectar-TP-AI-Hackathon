"""Removal of leftover document data from the ChromaDB files.

Deleting a collection only unlinks it: the text stays in free pages of the
SQLite file and in its full-text index, and the folder with the vectors stays on
disk. For confidential documents that is not a deletion, so all are cleaned up here.

The work is done by ``store_worker`` in a process of its own. ChromaDB brings its own
copy of SQLite, and on Linux two copies in one process do not see each other's file
locks, which damages the database.
"""

from __future__ import annotations

import logging
import subprocess
from collections.abc import Iterable
from pathlib import Path
from threading import Event, Lock
from uuid import UUID

from app.services.child_process import run_worker

logger = logging.getLogger(__name__)

_DATABASE_NAME = "chroma.sqlite3"
_TIMEOUT_SECONDS = 300.0

_cleanup_lock = Lock()
# Set from the start, because an earlier process may have stopped before its cleanup.
_cleanup_needed = Event()
_cleanup_needed.set()


def mark_deleted_data() -> None:
    """Note that a deletion left data behind for the next cleanup."""
    _cleanup_needed.set()


def erase_deleted_data(store_path: Path) -> None:
    """Wipe what deleted collections left in the store.

    A failure is only logged, because the next retention run tries again.
    """
    if not _is_on_disk(store_path):
        return
    with _cleanup_lock:
        # Asked inside the lock: whoever waited may find the work done.
        if not _cleanup_needed.is_set():
            return
        _cleanup_needed.clear()
        if not _run("erase", store_path):
            _cleanup_needed.set()


def blank_unused_index_space(store_path: Path, collection_ids: Iterable[UUID]) -> bool:
    """Overwrite the unused end of the vector files of freshly stored collections.

    ChromaDB writes room for at least 100 vectors and fills the rest with whatever its
    memory held before, which can be text of other documents. Nothing may be added to
    the collections meanwhile. Returns False when it has to be repeated.
    """
    ids = " ".join(map(str, collection_ids))
    if not ids or not _is_on_disk(store_path):
        return True
    return _run("blank", store_path, ids)


def _is_on_disk(store_path: Path) -> bool:
    """False for a store in memory. Must not open the file: see the top of this module."""
    return (store_path / _DATABASE_NAME).is_file()


def _run(task: str, store_path: Path, collection_ids: str = "") -> bool:
    try:
        run_worker(
            "app.services.store_worker",
            task,
            str(store_path.resolve() / _DATABASE_NAME),
            timeout=_TIMEOUT_SECONDS,
            stdin=collection_ids.encode(),
        )
    except subprocess.CalledProcessError as exc:
        # The worker only prints the type of the error.
        error = exc.stderr.decode(errors="replace").strip()
        logger.error("store cleanup failed: task=%s error=%s", task, error)
        return False
    except OSError as exc:
        logger.error("store cleanup not started: task=%s error=%s", task, type(exc).__name__)
        return False
    except subprocess.TimeoutExpired:
        logger.error("store cleanup timed out: task=%s", task)
        return False
    return True
