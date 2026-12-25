"""Semantic text chunking for vector storage.

Splits document text into overlapping chunks along paragraph/section
boundaries. Each chunk carries metadata for source traceability.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from uuid import uuid4

from app.services.knowledge_graph import (
    KnowledgeTriple,
    KnowledgeTripleExtractor,
    RuleBasedKnowledgeTripleExtractor,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class TextChunk:
    """A single chunk of text with traceability metadata."""

    chunk_id: str
    text: str
    file_name: str
    doc_type: str
    chapter_or_page: str
    chunk_index: int
    char_start: int
    char_end: int
    knowledge_triples: tuple[KnowledgeTriple, ...] = ()


_DEFAULT_CHUNK_SIZE = 1000
_DEFAULT_CHUNK_OVERLAP = 200
_SEPARATORS = ("\n\n", "\n", ". ", " ")
_DEFAULT_TRIPLE_EXTRACTOR = RuleBasedKnowledgeTripleExtractor()


def _split_text(
    text: str,
    chunk_size: int = _DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = _DEFAULT_CHUNK_OVERLAP,
    separators: tuple[str, ...] = _SEPARATORS,
) -> list[str]:
    """Split text at the coarsest separator that occurs in it.

    A part between two separators can still be longer than a chunk. Those are
    split again with the finer separators, and finally at a fixed width.
    """
    if len(text) <= chunk_size:
        return [text] if text.strip() else []

    for level, separator in enumerate(separators, start=1):
        if separator not in text:
            continue
        longest_regular_chunk = chunk_size + chunk_overlap + len(separator)
        chunks: list[str] = []
        for chunk in _merge_parts(text.split(separator), separator, chunk_size, chunk_overlap):
            if len(chunk) <= longest_regular_chunk:
                chunks.append(chunk)
            else:
                chunks.extend(_split_text(chunk, chunk_size, chunk_overlap, separators[level:]))
        return chunks

    return _split_fixed_width(text, chunk_size, chunk_overlap)


def _merge_parts(
    parts: list[str],
    separator: str,
    chunk_size: int,
    chunk_overlap: int,
) -> list[str]:
    """Join consecutive parts into chunks of about ``chunk_size`` characters."""
    chunks: list[str] = []
    current = ""
    for part in parts:
        candidate = f"{current}{separator}{part}" if current else part
        if len(candidate) > chunk_size and current:
            chunks.append(current.strip())
            current = f"{current[-chunk_overlap:]}{separator}{part}"
        else:
            current = candidate
    chunks.append(current.strip())
    return [chunk for chunk in chunks if chunk]


def _split_fixed_width(text: str, chunk_size: int, chunk_overlap: int) -> list[str]:
    chunks: list[str] = []
    for i in range(0, len(text), chunk_size - chunk_overlap):
        chunk = text[i : i + chunk_size]
        if chunk.strip():
            chunks.append(chunk.strip())
    return chunks


def chunk_document(
    pages: list[tuple[int, str]],
    file_name: str,
    doc_type: str,
    chunk_size: int = _DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = _DEFAULT_CHUNK_OVERLAP,
    triple_extractor: KnowledgeTripleExtractor | None = None,
) -> list[TextChunk]:
    """Split document pages into chunks with traceability metadata.

    Args:
        pages: List of (page_number, text) tuples.
        file_name: Original filename for metadata.
        doc_type: Classified document type.
        chunk_size: Target chunk size in characters.
        chunk_overlap: Overlap between consecutive chunks.
        triple_extractor: Optional strategy for lightweight GraphRAG extraction.

    Returns:
        List of TextChunk objects ready for vector storage.
    """
    all_chunks: list[TextChunk] = []
    global_index = 0
    running_offset = 0
    extractor = triple_extractor or _DEFAULT_TRIPLE_EXTRACTOR

    for page_num, page_text in pages:
        if not page_text.strip():
            running_offset += len(page_text)
            continue

        splits = _split_text(page_text, chunk_size, chunk_overlap)

        local_offset = 0
        for split in splits:
            local_offset = _locate(page_text, split, local_offset, chunk_overlap)
            char_start = running_offset + local_offset

            all_chunks.append(
                TextChunk(
                    chunk_id=str(uuid4()),
                    text=split,
                    file_name=file_name,
                    doc_type=doc_type,
                    chapter_or_page=f"page_{page_num}",
                    chunk_index=global_index,
                    char_start=char_start,
                    char_end=char_start + len(split),
                    knowledge_triples=_extract_triples(extractor, split, doc_type),
                )
            )
            global_index += 1

        running_offset += len(page_text)

    return all_chunks


def _locate(page_text: str, chunk: str, previous: int, chunk_overlap: int) -> int:
    """Find where a chunk starts. Chunks are literal slices in reading order.

    Splitting an oversized part again can make a chunk start at, or slightly
    before, the previous one, so the overlap is searched as well.
    """
    for start in (previous + 1, max(previous - chunk_overlap, 0), 0):
        position = page_text.find(chunk, start)
        if position >= 0:
            return position
    return previous


def _extract_triples(
    extractor: KnowledgeTripleExtractor,
    text: str,
    doc_type: str,
) -> tuple[KnowledgeTriple, ...]:
    try:
        return extractor.extract(text, doc_type)
    except Exception as exc:
        logger.warning(
            "knowledge triple extraction skipped: doc_type=%s error=%s",
            doc_type,
            type(exc).__name__,
        )
        return ()
