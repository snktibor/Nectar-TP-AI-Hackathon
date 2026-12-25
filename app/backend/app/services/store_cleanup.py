"""Removal of deleted document data from the ChromaDB files.

Deleting a collection only unlinks it: the text stays in free pages of the
SQLite file and in its full-text index, and the folder with the vectors stays on
disk. For confidential documents that is not a deletion, so all are cleaned up here.
"""

from __future__ import annotations

import logging
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from threading import Event, Lock
from uuid import UUID

logger = logging.getLogger(__name__)

_DATABASE_NAME = "chroma.sqlite3"
_COMPACT_TEXT_INDEX = (
    "INSERT INTO embedding_fulltext_search(embedding_fulltext_search) VALUES ('optimize')"
)
_LOCK_TIMEOUT_SECONDS = 30.0
_VECTOR_FILE_NAMES = frozenset(
    {"data_level0.bin", "header.bin", "length.bin", "link_lists.bin", "index_metadata.pickle"}
)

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
    database = store_path / _DATABASE_NAME
    if not database.is_file() or not _cleanup_needed.is_set():
        return
    _cleanup_needed.clear()
    try:
        with (
            _cleanup_lock,
            closing(_connect(database)) as connection,
        ):
            _compact_text_index(connection)
            # Rewrites the file. Also needed when SQLite reports no free pages, because
            # deleted text stays in the unused part of pages that are still in use.
            connection.execute("VACUUM")
            _remove_orphaned_vectors(store_path, connection)
    except (OSError, sqlite3.Error) as exc:
        _cleanup_needed.set()
        logger.warning("store cleanup incomplete: error=%s", type(exc).__name__)


def _connect(database: Path) -> sqlite3.Connection:
    # Without implicit transactions every statement releases its lock when it ends.
    return sqlite3.connect(database, timeout=_LOCK_TIMEOUT_SECONDS, isolation_level=None)


def _compact_text_index(connection: sqlite3.Connection) -> None:
    """Drop the index entries of deleted rows, from which their text can be rebuilt.

    The full-text index only marks deleted rows until its parts are merged.
    """
    try:
        connection.execute(_COMPACT_TEXT_INDEX)
    except sqlite3.OperationalError as exc:
        if "no such table" not in str(exc):  # A store without collections may lack it.
            raise


def _remove_orphaned_vectors(store_path: Path, connection: sqlite3.Connection) -> None:
    # Chroma registers a segment before it creates the folder. Listing the folders
    # first therefore never catches one that belongs to a new collection.
    folders = [folder for folder in store_path.iterdir() if _is_vector_folder(folder)]
    # ChromaDB can wait for the database while it holds the GIL. Reading its table row
    # by row would hold the database while waiting for the GIL, and both would hang.
    # The copy is made in one step, and reading it does not lock the database.
    connection.execute("CREATE TEMP TABLE segments_in_use AS SELECT id FROM segments")
    in_use = {row[0] for row in connection.execute("SELECT id FROM segments_in_use")}
    failures = 0
    for folder in folders:
        if folder.name not in in_use:
            try:
                _erase_folder(folder)
            except OSError:
                failures += 1  # One locked folder must not keep the others.
    if failures:
        raise OSError(f"{failures} vector folders could not be erased")


def _erase_folder(folder: Path) -> None:
    """Delete the folder, or at least its content while Chroma has the files open.

    Windows does not delete open files. The empty rest goes with a later run.
    """
    for file in folder.iterdir():
        file.write_bytes(b"")
    shutil.rmtree(folder, ignore_errors=True)


def _is_vector_folder(path: Path) -> bool:
    try:
        UUID(path.name)
    except ValueError:
        return False
    return path.is_dir() and {entry.name for entry in path.iterdir()} <= _VECTOR_FILE_NAMES
