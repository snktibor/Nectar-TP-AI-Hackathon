"""Validation of untrusted uploads: file name, declared type and real content."""

from __future__ import annotations

import io
import re
import unicodedata
import zipfile

ACCEPTED_EXTENSIONS = (".pdf", ".docx")

_MAX_FILENAME_LENGTH = 180
_PDF_HEADER_WINDOW = 1024
_MAX_DOCX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024
_MAX_DOCX_XML_BYTES = 50 * 1024 * 1024  # Everything but images is parsed into memory.
_MAX_DOCX_ENTRIES = 5_000
_MAX_ZIP_DIRECTORY_BYTES = 2 * 1024 * 1024
_DOCX_MEDIA_FOLDER = "word/media/"
DOCX_MAIN_PART = re.compile(r"word/document\d*\.xml")
# Characters that could break out of log lines, headers, prompts or paths.
_UNSAFE_CHARACTERS = re.compile(r'[<>:"|?*]')


class InvalidUploadError(ValueError):
    """The upload was rejected. Code and message are safe to show to clients."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def file_extension(filename: str) -> str:
    """Return the lower-case extension including the dot, or an empty string."""
    _, dot, extension = filename.rpartition(".")
    return f".{extension.lower()}" if dot else ""


def sanitize_filename(raw_name: str | None) -> str:
    """Reduce a client-supplied name to a safe, printable basename.

    Letters of every alphabet are kept, because the name is shown in findings
    and used as the citation key.
    """
    basename = unicodedata.normalize("NFC", raw_name or "").replace("\\", "/").rpartition("/")[2]
    printable = "".join(char for char in basename if unicodedata.category(char)[0] != "C")
    cleaned = " ".join(_UNSAFE_CHARACTERS.sub("_", printable).split())

    extension = file_extension(cleaned)
    if extension not in ACCEPTED_EXTENSIONS:
        raise InvalidUploadError(
            "UNSUPPORTED_FILE_TYPE",
            f"Unsupported file type. Accepted: {', '.join(ACCEPTED_EXTENSIONS)}.",
        )
    stem = cleaned[: -len(extension)].strip(" .")
    if not stem:
        raise InvalidUploadError("INVALID_FILE", "Uploaded file has no usable filename.")
    return f"{stem[: _MAX_FILENAME_LENGTH - len(extension)]}{extension}"


def validate_content(filename: str, payload: bytes) -> None:
    """Check that the bytes really are what the extension claims."""
    if not payload:
        raise InvalidUploadError("EMPTY_FILE", f"File '{filename}' is empty.")
    if file_extension(filename) == ".pdf":
        is_valid = b"%PDF-" in payload[:_PDF_HEADER_WINDOW]
    else:
        is_valid = _is_safe_docx(payload)
    if not is_valid:
        raise InvalidUploadError(
            "INVALID_FILE_CONTENT",
            f"The content of '{filename}' does not match its file type.",
        )


def _is_safe_docx(payload: bytes) -> bool:
    """Accept real DOCX archives only, and refuse decompression bombs.

    ``zipfile`` never inflates an entry past its declared size, so summing the
    declared sizes is a sound upper bound.
    """
    if not _has_small_zip_directory(payload):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            entries = archive.infolist()
    except (zipfile.BadZipFile, ValueError, NotImplementedError):
        return False
    return (
        len(entries) <= _MAX_DOCX_ENTRIES
        and sum(entry.file_size for entry in entries) <= _MAX_DOCX_UNCOMPRESSED_BYTES
        and sum(e.file_size for e in entries if not e.filename.startswith(_DOCX_MEDIA_FOLDER))
        <= _MAX_DOCX_XML_BYTES
        and any(DOCX_MAIN_PART.fullmatch(entry.filename) for entry in entries)
    )


def _has_small_zip_directory(payload: bytes) -> bool:
    """Check the size of the entry list before ``zipfile`` reads all of it into memory."""
    end_record_size = 22
    start = payload.rfind(b"PK\x05\x06", -(end_record_size + 65_535), len(payload) - 18)
    if start < 0 or payload[max(start - 20, 0) : start].startswith(b"PK\x06\x07"):
        return False  # No ZIP file, or a ZIP64 one, which no real DOCX needs.
    directory_size = int.from_bytes(payload[start + 12 : start + 16], "little")
    return directory_size <= _MAX_ZIP_DIRECTORY_BYTES
