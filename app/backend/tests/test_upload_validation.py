"""Upload validation: file names, real content type and decompression bombs."""

from __future__ import annotations

import io
import zipfile

import pytest

from app.services import upload_validation
from app.services.upload_validation import InvalidUploadError, sanitize_filename, validate_content


def _zip(*names: str, content: bytes = b"<xml/>") -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in names:
            archive.writestr(name, content)
    return buffer.getvalue()


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("../../etc/szerződés.pdf", "szerződés.pdf"),
        ("C:\\Users\\x\\Local File 2024.PDF", "Local File 2024.pdf"),
        ("a\r\nINFO forged log line.pdf", "aINFO forged log line.pdf"),
        ("invoice\u202efdp.docx", "invoicefdp.docx"),
        ('<img src=x onerror="a">.pdf', "_img src=x onerror=_a__.pdf"),
        ("x" * 500 + ".pdf", "x" * 176 + ".pdf"),
    ],
)
def test_sanitize_filename_keeps_a_safe_basename(raw: str, expected: str) -> None:
    assert sanitize_filename(raw) == expected


@pytest.mark.parametrize("raw", [None, "", "noextension", "run.exe", "a.pdf.html", ".pdf", "/"])
def test_sanitize_filename_rejects_unusable_names(raw: str | None) -> None:
    with pytest.raises(InvalidUploadError):
        sanitize_filename(raw)


@pytest.mark.parametrize(
    ("filename", "payload"),
    [
        ("a.pdf", b""),
        ("a.pdf", b"<html><script>alert(1)</script></html>"),
        ("a.docx", b"%PDF-1.7"),
        ("a.docx", b"PK\x03\x04 truncated"),
        ("a.docx", _zip("xl/workbook.xml")),
    ],
)
def test_validate_content_rejects_mismatched_bytes(filename: str, payload: bytes) -> None:
    with pytest.raises(InvalidUploadError):
        validate_content(filename, payload)


def test_validate_content_accepts_real_types() -> None:
    validate_content("a.pdf", b"%PDF-1.7\n...")
    validate_content("a.docx", _zip("[Content_Types].xml", "word/document.xml"))


def test_validate_content_rejects_decompression_bomb(monkeypatch) -> None:
    monkeypatch.setattr(upload_validation, "_MAX_DOCX_UNCOMPRESSED_BYTES", 1_000_000)
    bomb = _zip("word/document.xml", content=b"\0" * 2_000_000)

    assert len(bomb) < 10_000
    with pytest.raises(InvalidUploadError):
        validate_content("a.docx", bomb)


def test_text_parts_are_limited_under_any_name(monkeypatch) -> None:
    monkeypatch.setattr(upload_validation, "_MAX_DOCX_XML_BYTES", 1_000)
    with pytest.raises(InvalidUploadError):
        validate_content("a.docx", _zip("word/document.xml", "word/main.bin", content=b"x" * 900))

    with_image = _zip("word/document.xml", "word/media/image1.png", content=b"x" * 900)
    validate_content("a.docx", with_image)


def test_archives_with_a_huge_entry_list_are_refused_before_reading_it(monkeypatch) -> None:
    monkeypatch.setattr(upload_validation, "_MAX_ZIP_DIRECTORY_BYTES", 10_000)
    crowded = _zip("word/document.xml", *(f"part{index}.xml" for index in range(1_000)))

    def fail(*_args):
        raise AssertionError("the entry list was read")

    monkeypatch.setattr(upload_validation.zipfile, "ZipFile", fail)
    with pytest.raises(InvalidUploadError):
        validate_content("a.docx", crowded)
