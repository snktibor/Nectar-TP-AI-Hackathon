"""Document text extraction for PDF and DOCX files.

Uses pypdf for PDF and lxml for DOCX. Returns structured text
with page/section boundaries preserved for downstream chunking.
"""

from __future__ import annotations

import io
import logging
import zipfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field, replace
from typing import Any

logger = logging.getLogger(__name__)

# Limits for hostile or damaged files. Real packages stay far below them.
_MAX_PAGES = 3_000
# Indexing takes about 40 ms per 1,000 characters and cannot be interrupted.
MAX_TOTAL_CHARACTERS = 2_000_000
_MAX_DOCX_ELEMENTS = 2_000_000

UNREADABLE_MESSAGE = "The document could not be read. It may be damaged or password protected."
TOO_LARGE_MESSAGE = "The document is too long to be processed."

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_PARAGRAPH, _TABLE, _ROW, _CELL = f"{_W}p", f"{_W}tbl", f"{_W}tr", f"{_W}tc"
_RUN, _TEXT = f"{_W}r", f"{_W}t"
_BREAK_TEXT = {f"{_W}tab": "\t", f"{_W}br": "\n", f"{_W}cr": "\n"}


class _DocumentTooLargeError(ValueError):
    """The extracted content exceeds the processing limits."""


@dataclass(frozen=True)
class PageContent:
    """Text content of a single page or section with its ordinal."""

    page_number: int
    text: str


@dataclass
class ParsedDocument:
    """Full extraction result for one uploaded file."""

    filename: str
    pages: list[PageContent] = field(default_factory=list)
    error: str | None = None

    @property
    def page_count(self) -> int:
        return len(self.pages)

    def first_n_pages_text(self, n: int = 2) -> str:
        return "\n\n".join(p.text for p in self.pages[:n])


def parse_document(filename: str, content: bytes) -> ParsedDocument:
    """Extract the text of a file. Problems are reported in ``error``, not raised."""
    extract = _EXTRACTORS.get(filename.lower().rpartition(".")[2])
    if extract is None:
        return ParsedDocument(
            filename=filename, error="Unsupported file type. Only PDF and DOCX are accepted."
        )
    try:
        return ParsedDocument(filename=filename, pages=_within_limits(extract(content)))
    except _DocumentTooLargeError:
        logger.warning("document exceeds the processing limits")
        return ParsedDocument(filename=filename, error=TOO_LARGE_MESSAGE)
    except Exception as exc:
        logger.warning("document extraction failed: error=%s", type(exc).__name__)
        return ParsedDocument(filename=filename, error=UNREADABLE_MESSAGE)


def _within_limits(pages: Iterator[PageContent]) -> list[PageContent]:
    accepted: list[PageContent] = []
    total_characters = 0
    for page in pages:
        total_characters += len(page.text)
        if page.page_number > _MAX_PAGES or total_characters > MAX_TOTAL_CHARACTERS:
            raise _DocumentTooLargeError
        if page.text:
            accepted.append(replace(page, text=_without_lone_surrogates(page.text)))
    return accepted


def _without_lone_surrogates(text: str) -> str:
    """Join surrogate pairs and replace broken ones, which no tokenizer or encoder accepts."""
    return text.encode("utf-16", "surrogatepass").decode("utf-16", "replace")


# The parser libraries are imported on use: each upload is parsed in a process of
# its own, which should load only the one it needs.
def _pdf_pages(content: bytes) -> Iterator[PageContent]:
    from pypdf import PdfReader

    for number, page in enumerate(PdfReader(io.BytesIO(content)).pages, start=1):
        yield PageContent(page_number=number, text=(page.extract_text() or "").strip())


def _docx_sections(content: bytes) -> Iterator[PageContent]:
    """Yield blocks of text separated by empty paragraphs, tables included.

    DOCX files carry no page numbers, so the ordinal of the block stands in for one.
    The main XML part is read directly. A DOCX library follows links to parts under
    any name, which evades the size limits of the upload, and it repeats merged cells
    for every column they span, which turns long tables into minutes of work.
    """
    from lxml import etree

    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        main_part = archive.read("word/document.xml")
    safe_parser = etree.XMLParser(resolve_entities=False, no_network=True)
    body = etree.fromstring(main_part, safe_parser).find(f"{_W}body")
    if body is None:
        raise ValueError("The document has no body.")
    if sum(1 for _ in body.iter()) > _MAX_DOCX_ELEMENTS:
        raise _DocumentTooLargeError

    section: list[str] = []
    number = 0
    for block in body.iterchildren(_PARAGRAPH, _TABLE):
        text = _table_text(block) if block.tag == _TABLE else _paragraph_text(block)
        if text:
            section.append(text)
        elif section:
            number += 1
            yield PageContent(page_number=number, text="\n".join(section))
            section = []
    if section:
        yield PageContent(page_number=number + 1, text="\n".join(section))


def _paragraph_text(paragraph: Any) -> str:
    parts = (
        node.text or "" if node.tag == _TEXT else _BREAK_TEXT[node.tag]
        for node in paragraph.iter(_TEXT, *_BREAK_TEXT)
        # Tab stops in the paragraph properties share the tag of a real tab.
        if node.tag == _TEXT or node.getparent().tag == _RUN
    )
    return "".join(parts).strip()


def _table_text(table: Any) -> str:
    """Render one line per row, with cells separated by a bar."""
    rows = (
        " | ".join(_cell_text(cell) for cell in row.iterchildren(_CELL))
        for row in table.iterchildren(_ROW)
    )
    return "\n".join(row for row in rows if row.strip(" |"))


def _cell_text(cell: Any) -> str:
    return " ".join(filter(None, map(_paragraph_text, cell.iter(_PARAGRAPH))))


_EXTRACTORS: dict[str, Callable[[bytes], Iterator[PageContent]]] = {
    "pdf": _pdf_pages,
    "docx": _docx_sections,
}
