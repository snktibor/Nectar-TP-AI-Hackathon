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

from app.services.upload_validation import DOCX_MAIN_PART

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
_TEXT = f"{_W}t"
_SIGNS = {
    f"{_W}tab": "\t",
    f"{_W}ptab": "\t",
    f"{_W}br": "\n",
    f"{_W}cr": "\n",
    f"{_W}noBreakHyphen": "-",
}
# Content controls, custom XML and tracked insertions wrap blocks, rows and cells.
_WRAPPERS = frozenset(
    f"{_W}{name}" for name in ("sdt", "sdtContent", "customXml", "ins", "moveTo")
)
# Paragraph properties (tab stops), deleted text, the old place of moved text, and the
# second copy of a text box for old programs.
_SKIPPED = frozenset(
    {
        f"{_W}pPr",
        f"{_W}del",
        f"{_W}moveFrom",
        "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback",
    }
)
_DOCX_MAIN_PART_RELATION = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"
)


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

    safe_parser = etree.XMLParser(resolve_entities=False, no_network=True)
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        relations = etree.fromstring(archive.read("_rels/.rels"), safe_parser)
        main_part = archive.read(_docx_main_part(relations))
    body = etree.fromstring(main_part, safe_parser).find(f"{_W}body")
    if body is None:
        raise ValueError("The document has no body.")
    if sum(1 for _ in body.iter()) > _MAX_DOCX_ELEMENTS:
        raise _DocumentTooLargeError

    section: list[str] = []
    number = 0
    for block in _children(body, _PARAGRAPH, _TABLE):
        text = _table_text(block) if block.tag == _TABLE else "\n".join(_paragraphs(block))
        if text:
            section.append(text)
        elif section:
            number += 1
            yield PageContent(page_number=number, text="\n".join(section))
            section = []
    if section:
        yield PageContent(page_number=number + 1, text="\n".join(section))


def _docx_main_part(relations: Any) -> str:
    """Name of the part that Word would show. Some versions call it ``document2.xml``."""
    for relation in relations.iterchildren():
        if relation.get("Type") == _DOCX_MAIN_PART_RELATION:
            name = str(relation.get("Target")).removeprefix("/")
            if DOCX_MAIN_PART.fullmatch(name):
                return name
    raise ValueError("The document has no usable main part.")


def _children(parent: Any, *tags: str) -> Iterator[Any]:
    """Yield the children with these tags, also those inside a wrapper element."""
    for child in parent.iterchildren():
        if child.tag in tags:
            yield child
        elif child.tag in _WRAPPERS:
            yield from _children(child, *tags)


def _table_text(table: Any) -> str:
    """Render one line per row, with cells separated by a bar."""
    rows = (
        " | ".join(" ".join(_paragraphs(cell)) for cell in _children(row, _CELL))
        for row in _children(table, _ROW)
    )
    return "\n".join(row for row in rows if row.strip(" |"))


def _paragraphs(element: Any) -> list[str]:
    """Text of every paragraph in the element, text boxes and nested tables included."""
    from lxml import etree

    paragraphs: list[list[str]] = [[]]
    walker = etree.iterwalk(
        element, events=("start", "end"), tag=(_PARAGRAPH, _TEXT, *_SIGNS, *_SKIPPED)
    )
    for event, node in walker:
        if node.tag == _PARAGRAPH:
            paragraphs.append([])  # At its end too: text may follow a text box.
        elif event == "end":
            continue
        elif node.tag in _SKIPPED:
            walker.skip_subtree()
        else:
            paragraphs[-1].append(_SIGNS.get(node.tag) or node.text or "")
    return [text for parts in paragraphs if (text := "".join(parts).strip())]


_EXTRACTORS: dict[str, Callable[[bytes], Iterator[PageContent]]] = {
    "pdf": _pdf_pages,
    "docx": _docx_sections,
}
