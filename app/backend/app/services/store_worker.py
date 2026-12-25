"""Child process of ``store_cleanup``, which explains why this is a process of its own.

    python -m app.services.store_worker erase <database>
    python -m app.services.store_worker blank <database>    (collection ids on stdin)
"""

from __future__ import annotations

import shutil
import sqlite3
import struct
import sys
from contextlib import closing
from pathlib import Path
from uuid import UUID

_LOCK_TIMEOUT_SECONDS = 30.0
_COMPACT_TEXT_INDEX = (
    "INSERT INTO embedding_fulltext_search(embedding_fulltext_search) VALUES ('optimize')"
)
_LENGTH_SIZE = 4
_VECTOR_FILE_NAMES = frozenset(
    {"data_level0.bin", "header.bin", "length.bin", "link_lists.bin", "index_metadata.pickle"}
)


def erase(database: Path) -> None:
    """Remove the text and the vectors of deleted collections from the files."""
    with closing(_connect(database)) as connection:
        _compact_text_index(connection)
        # Rewrites the file. Also needed when SQLite reports no free pages, because
        # deleted text stays in the unused part of pages that are still in use.
        connection.execute("VACUUM")
        _remove_orphaned_vectors(database.parent, connection)


def blank(database: Path, collection_ids: set[str]) -> None:
    """Overwrite the unused end of the vector files of these collections."""
    with closing(_connect(database)) as connection:
        segments = _segments(connection)
    for segment_id, collection_id in segments.items():
        folder = database.parent / segment_id
        if collection_id in collection_ids and folder.is_dir():
            _blank_unused_space(folder)


def _connect(database: Path) -> sqlite3.Connection:
    # Without implicit transactions every statement releases its lock when it ends.
    return sqlite3.connect(database, timeout=_LOCK_TIMEOUT_SECONDS, isolation_level=None)


def _segments(connection: sqlite3.Connection) -> dict[str, str]:
    """Return the collection of every segment."""
    return dict(connection.execute("SELECT id, collection FROM segments").fetchall())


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
    in_use = _segments(connection)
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


def _blank_unused_space(folder: Path) -> None:
    # The header holds the offset, the capacity, the used count and the element size.
    _, capacity, used, element_size = struct.unpack_from(
        "<4Q", (folder / "header.bin").read_bytes(), 4
    )
    for name, size in (("data_level0.bin", element_size), ("length.bin", _LENGTH_SIZE)):
        file = folder / name
        unused = file.stat().st_size - used * size
        if used > capacity or not 0 <= unused <= (capacity - used) * size:
            raise RuntimeError(f"unknown format of the ChromaDB file {name}")
        with file.open("r+b") as stream:
            stream.seek(used * size)
            stream.write(bytes(unused))


def main() -> None:
    task, database = sys.argv[1:]
    try:
        if task == "erase":
            erase(Path(database))
        else:
            blank(Path(database), set(sys.stdin.read().split()))
    except Exception as exc:
        # The message could quote document content.
        sys.exit(type(exc).__name__)


if __name__ == "__main__":
    main()
