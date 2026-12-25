"""Document text extraction for PDF and DOCX files.

Uses pypdf for PDF and python-docx for DOCX. Returns structured text
with page/section boundaries preserved for downstream chunking.
"""

from __future__ import annotations

import io
import logging
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from pypdf import PdfReader

logger = logging.getLogger(__name__)

# Limits for hostile or damaged files. Real packages stay far below them.
_MAX_PAGES = 3_000
_MAX_TOTAL_CHARACTERS = 20_000_000

_UNREADABLE_MESSAGE = "The document could not be read. It may be damaged or password protected."
_TOO_LARGE_MESSAGE = "The document is too long to be processed."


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
        return ParsedDocument(filename=filename, error=_TOO_LARGE_MESSAGE)
    except Exception as exc:
        logger.warning("document extraction failed: error=%s", type(exc).__name__)
        return ParsedDocument(filename=filename, error=_UNREADABLE_MESSAGE)


def _within_limits(pages: Iterator[PageContent]) -> list[PageContent]:
    accepted: list[PageContent] = []
    total_characters = 0
    for page in pages:
        total_characters += len(page.text)
        if page.page_number > _MAX_PAGES or total_characters > _MAX_TOTAL_CHARACTERS:
            raise _DocumentTooLargeError
        if page.text:
            accepted.append(page)
    return accepted


def _pdf_pages(content: bytes) -> Iterator[PageContent]:
    for number, page in enumerate(PdfReader(io.BytesIO(content)).pages, start=1):
        yield PageContent(page_number=number, text=(page.extract_text() or "").strip())


def _docx_sections(content: bytes) -> Iterator[PageContent]:
    """Yield blocks of text separated by empty paragraphs, tables included.

    DOCX files carry no page numbers, so the ordinal of the block stands in for one.
    """
    section: list[str] = []
    number = 0
    for block in Document(io.BytesIO(content)).iter_inner_content():
        text = _table_text(block) if isinstance(block, Table) else _paragraph_text(block)
        if text:
            section.append(text)
        elif section:
            number += 1
            yield PageContent(page_number=number, text="\n".join(section))
            section = []
    if section:
        yield PageContent(page_number=number + 1, text="\n".join(section))


def _paragraph_text(paragraph: Paragraph) -> str:
    return paragraph.text.strip()


def _table_text(table: Table) -> str:
    """Render one line per row, with cells separated by a bar."""
    rows = (" | ".join(cell.text.strip() for cell in row.cells) for row in table.rows)
    return "\n".join(row for row in rows if row.strip(" |"))


_EXTRACTORS: dict[str, Callable[[bytes], Iterator[PageContent]]] = {
    "pdf": _pdf_pages,
    "docx": _docx_sections,
}
