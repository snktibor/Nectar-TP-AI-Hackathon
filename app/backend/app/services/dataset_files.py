"""Lookup of the bundled demo documents by file name."""

from __future__ import annotations

from pathlib import Path, PurePosixPath


def load_from_datasets(datasets_root: Path, filename: str) -> bytes | None:
    """Return the dataset file whose name matches, ignoring case and separators.

    The requested name is only ever compared with names found on disk and never
    becomes part of a path, so it cannot escape ``datasets_root``.
    """
    wanted = _normalize(PurePosixPath(filename.replace("\\", "/")).name)
    if not wanted or not datasets_root.is_dir():
        return None
    for candidate in sorted(datasets_root.glob("*/*")):
        if _normalize(candidate.name) == wanted and candidate.is_file():
            return candidate.read_bytes()
    return None


def _normalize(filename: str) -> str:
    return "".join(char for char in filename.lower() if char.isalnum())
