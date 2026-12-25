"""Helpers for browser-friendly original file responses."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException, status
from fastapi.responses import Response

_FILE_CACHE_CONTROL = "private, max-age=300"


def build_file_response(
    payload: bytes | Path,
    filename: str,
    media_type: str,
    range_header: str | None,
) -> Response:
    """Build a full or byte-range response for inline document viewing.

    For a file on disk only the requested part is read, because PDF viewers send
    many small range requests for the same large file.
    """
    size = payload.stat().st_size if isinstance(payload, Path) else len(payload)
    headers = _file_response_headers(filename, size)
    if range_header is None or size == 0:
        content = _read_slice(payload, 0, size)
        return Response(content=content, media_type=media_type, headers=headers)

    byte_range = parse_byte_range(range_header, size)
    if byte_range is None:
        raise HTTPException(
            status_code=status.HTTP_416_RANGE_NOT_SATISFIABLE,
            detail={"code": "INVALID_RANGE", "message": "Requested byte range is not satisfiable."},
            headers={"Content-Range": f"bytes */{size}"},
        )

    start, end = byte_range
    partial = _read_slice(payload, start, end + 1)
    headers["Content-Length"] = str(len(partial))
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return Response(
        content=partial,
        media_type=media_type,
        headers=headers,
        status_code=status.HTTP_206_PARTIAL_CONTENT,
    )


def _read_slice(source: bytes | Path, start: int, stop: int) -> bytes:
    if isinstance(source, bytes):
        return source[start:stop]
    with source.open("rb") as file_handle:
        file_handle.seek(start)
        return file_handle.read(stop - start)


def parse_byte_range(range_header: str, size_bytes: int) -> tuple[int, int] | None:
    """Parse a single HTTP byte range into inclusive start/end offsets."""
    if not range_header.startswith("bytes=") or "," in range_header:
        return None

    range_spec = range_header.removeprefix("bytes=").strip()
    if "-" not in range_spec:
        return None

    start_text, end_text = range_spec.split("-", 1)
    if not start_text and not end_text:
        return None

    try:
        if not start_text:
            suffix_length = int(end_text)
            if suffix_length <= 0:
                return None
            start = max(size_bytes - suffix_length, 0)
            end = size_bytes - 1
        else:
            start = int(start_text)
            end = int(end_text) if end_text else size_bytes - 1
    except ValueError:
        return None

    if start < 0 or end < start or start >= size_bytes:
        return None

    return start, min(end, size_bytes - 1)


def _file_response_headers(filename: str, size_bytes: int) -> dict[str, str]:
    return {
        "Accept-Ranges": "bytes",
        "Cache-Control": _FILE_CACHE_CONTROL,
        "Content-Disposition": _inline_disposition(filename),
        "Content-Length": str(size_bytes),
    }


def _inline_disposition(filename: str) -> str:
    """Build the header so non-ASCII names (e.g. Hungarian "ő") do not break latin-1 encoding."""
    safe_name = "".join(c for c in Path(filename).name if c.isprintable() and c != '"')
    ascii_name = safe_name.encode("ascii", "replace").decode().replace("?", "_")
    disposition = f'inline; filename="{ascii_name}"'
    if ascii_name != safe_name:
        disposition += f"; filename*=UTF-8''{quote(safe_name, safe='')}"
    return disposition
