"""Parsing and chunking: tables, damaged files, limits and exact offsets."""

from __future__ import annotations

import asyncio
import io
import random
import subprocess
import sys
import time
import zipfile

import pytest
from docx import Document

from app.core.settings import get_settings
from app.services import document_parser, isolated_parser
from app.services.chunker import chunk_document
from app.services.document_parser import PageContent, parse_document
from app.services.isolated_parser import parse_batch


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
        assert parsed.error == document_parser.UNREADABLE_MESSAGE


def test_extraction_stops_at_the_character_limit(monkeypatch) -> None:
    monkeypatch.setattr(document_parser, "MAX_TOTAL_CHARACTERS", 10)

    assert parse_document("a.docx", _docx()).error == document_parser.TOO_LARGE_MESSAGE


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


def test_offsets_stay_exact_when_oversized_paragraphs_are_split_again() -> None:
    randomizer = random.Random(7)  # noqa: S311 - reproducible sample text
    for _ in range(200):
        text = "\n\n".join(
            " ".join(f"szó{randomizer.randrange(5000)}" for _ in range(length))
            for length in (randomizer.randrange(5, 260) for _ in range(4))
        )
        for chunk in chunk_document([(1, text)], "a.pdf", "contract"):
            assert text[chunk.char_start : chunk.char_end] == chunk.text


def _docx_with_body(xml: str) -> bytes:
    source = io.BytesIO()
    Document().save(source)
    target = io.BytesIO()
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as new:
        for name in old.namelist():
            data = old.read(name)
            if name == "word/document.xml":
                data = data.replace(b"<w:body>", b"<w:body>" + xml.encode())
            new.writestr(name, data)
    return target.getvalue()


def _cell(text: str, properties: str = "") -> str:
    return f"<w:tc><w:tcPr>{properties}</w:tcPr><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:tc>"


def test_merged_cells_are_read_once_and_quickly() -> None:
    wide = "<w:tr>" + _cell("széles", '<w:gridSpan w:val="1000000000"/>') + "</w:tr>"
    tall = "".join(
        f"<w:tr>{_cell('csoport' if row == 0 else '', '<w:vMerge/>')}{_cell(f'sor {row}')}</w:tr>"
        for row in range(3_000)
    )

    started = time.monotonic()
    parsed = parse_document("a.docx", _docx_with_body(f"<w:tbl>{wide}{tall}</w:tbl>"))

    assert time.monotonic() - started < 5
    assert parsed.error is None
    assert parsed.pages[0].text.startswith("széles\ncsoport | sor 0\n | sor 1\n")


@pytest.mark.asyncio
async def test_isolated_parser_returns_the_same_result() -> None:
    parsed, broken = await parse_batch([("szamla.docx", _docx()), ("x.pdf", b"%PDF-1.7 broken")])

    assert parsed == parse_document("szamla.docx", _docx())
    assert broken.error == document_parser.UNREADABLE_MESSAGE


@pytest.mark.asyncio
async def test_hanging_parser_is_killed_and_the_request_budget_ends(monkeypatch, tmp_path) -> None:
    survived = tmp_path / "survived"
    script = f"import time, pathlib; time.sleep(3); pathlib.Path({str(survived)!r}).touch()"
    run, started = subprocess.run, []

    def run_hanging_child(_command, **options):
        started.append(options["timeout"])
        return run([sys.executable, "-c", script], **options)

    monkeypatch.setattr(isolated_parser.subprocess, "run", run_hanging_child)
    monkeypatch.setattr(get_settings(), "parse_timeout_s", 1.0)

    parsed = await parse_batch([(f"{index}.docx", b"") for index in range(6)])

    assert [document.error for document in parsed] == [document_parser.TOO_LARGE_MESSAGE] * 6
    assert len(started) == isolated_parser._MAX_PARALLEL_PARSERS
    await asyncio.sleep(3)
    assert not survived.exists()


def test_broken_surrogates_are_replaced() -> None:
    pages = document_parser._within_limits(iter([PageContent(1, "a\ud800b \ud83d\ude00")]))

    assert pages == [PageContent(1, "a\ufffdb \U0001f600")]


def test_only_the_main_docx_part_is_read() -> None:
    source, target = io.BytesIO(_docx()), io.BytesIO()
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w") as new:
        for name in old.namelist():
            data = old.read(name)
            if name == "_rels/.rels":
                data = data.replace(b"word/document.xml", b"word/media/hidden.bin")
            new.writestr(name, data)
        new.writestr("word/media/hidden.bin", old.read("word/document.xml").replace(b"HIG", b"XXX"))

    assert "HIG-2024-04" in parse_document("a.docx", target.getvalue()).pages[0].text


def test_parser_process_gets_no_credentials(monkeypatch) -> None:
    monkeypatch.setenv("NECTAR_ANTHROPIC_API_KEY", "not-a-real-key")

    assert "not-a-real-key" not in isolated_parser._child_environment().values()
