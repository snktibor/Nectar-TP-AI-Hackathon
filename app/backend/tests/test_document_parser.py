"""Parsing and chunking: tables, damaged files, limits and exact offsets."""

from __future__ import annotations

import io

from docx import Document

from app.services import document_parser
from app.services.chunker import chunk_document
from app.services.document_parser import PageContent, parse_document


def _docx() -> bytes:
    document = Document()
    document.add_paragraph("Számla HIG-2024-04")
    table = document.add_table(rows=2, cols=2)
    content = (("Tétel", "Összeg"), ("Licencdíj", "50 000 000 Ft"))
    for row, values in zip(table.rows, content, strict=True):
        for cell, value in zip(row.cells, values, strict=True):
            cell.text = value
    document.add_paragraph("")
    document.add_paragraph("Második szakasz")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def test_docx_tables_are_part_of_the_text() -> None:
    parsed = parse_document("szamla.docx", _docx())

    assert parsed.error is None
    assert parsed.pages == [
        PageContent(1, "Számla HIG-2024-04\nTétel | Összeg\nLicencdíj | 50 000 000 Ft"),
        PageContent(2, "Második szakasz"),
    ]


def test_parser_errors_do_not_leak_internals() -> None:
    for name in ("broken.pdf", "broken.docx"):
        parsed = parse_document(name, b"%PDF-1.7 not really a document")
        assert parsed.error == document_parser._UNREADABLE_MESSAGE


def test_extraction_stops_at_the_character_limit(monkeypatch) -> None:
    monkeypatch.setattr(document_parser, "_MAX_TOTAL_CHARACTERS", 10)

    assert parse_document("a.docx", _docx()).error == document_parser._TOO_LARGE_MESSAGE


def test_chunk_offsets_point_at_the_chunk_text() -> None:
    first = "\n".join(f"Sor {i}: a szolgáltatási díj összege {i * 1000} Ft." for i in range(100))
    second = "Rövid oldal."

    chunks = chunk_document([(1, first), (2, second)], "a.pdf", "contract")

    assert len(chunks) > 3
    for chunk in chunks:
        assert (first + second)[chunk.char_start : chunk.char_end] == chunk.text


def test_long_paragraphs_are_split_even_when_blank_lines_exist() -> None:
    text = "Bevezetés\n\n" + "szó " * 2_000 + "\n\n" + "x" * 5_000

    chunks = chunk_document([(1, text)], "a.pdf", "contract")

    assert max(len(chunk.text) for chunk in chunks) <= 1_202
