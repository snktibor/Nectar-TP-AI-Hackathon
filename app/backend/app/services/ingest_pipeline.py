"""Document ingest pipeline: parse → classify → chunk → enrich → vectorize.

Orchestrates the full ingestion flow for a batch of uploaded files.
Each file is processed independently; failures in one file do not
block the others.
"""

from __future__ import annotations

import asyncio
import logging
from uuid import UUID, uuid4

from app.models.schemas import IngestedDocument
from app.services.chunker import chunk_document
from app.services.document_classifier import classify_document
from app.services.document_parser import (
    MAX_TOTAL_CHARACTERS,
    TOO_LARGE_MESSAGE,
    ParsedDocument,
)
from app.services.isolated_parser import parse_batch
from app.services.vector_store import finish_ingest, store_chunks

logger = logging.getLogger(__name__)


def ingest_document(
    session_id: UUID, content_size: int, parsed: ParsedDocument
) -> IngestedDocument:
    """Index one parsed document. Problems are reported in the result, not raised."""
    error = parsed.error
    if error is None:
        try:
            return _index_document(session_id, content_size, parsed)
        except Exception as exc:
            logger.error("document indexing failed: error=%s", type(exc).__name__)
            error = "The document could not be processed."
    return IngestedDocument(
        document_id=uuid4(),
        filename=parsed.filename,
        size_bytes=content_size,
        detected_type="unknown",
        confidence=0.0,
        page_count=0,
        chunk_count=0,
        status="failed",
        error=error,
    )


def _index_document(
    session_id: UUID, content_size: int, parsed: ParsedDocument
) -> IngestedDocument:
    """Classify, chunk and store one parsed document."""
    document_id = uuid4()
    filename = parsed.filename

    sample_text = parsed.first_n_pages_text(n=5)
    classification = classify_document(sample_text, filename=filename)

    pages_for_chunking = [(p.page_number, p.text) for p in parsed.pages]
    chunks = chunk_document(
        pages=pages_for_chunking,
        file_name=filename,
        doc_type=classification.doc_type,
    )

    stored_count = store_chunks(
        session_id,
        document_id,
        chunks,
        filename=filename,
        doc_type=classification.doc_type,
    )

    logger.info(
        "Ingested %s → doc_id=%s type=%s confidence=%.2f pages=%d chunks=%d",
        filename,
        document_id,
        classification.doc_type,
        classification.confidence,
        parsed.page_count,
        stored_count,
    )

    return IngestedDocument(
        document_id=document_id,
        filename=filename,
        size_bytes=content_size,
        detected_type=classification.doc_type,
        confidence=classification.confidence,
        page_count=parsed.page_count,
        chunk_count=stored_count,
        status="success",
    )


def _limit_total_text(documents: list[ParsedDocument]) -> None:
    """Refuse the documents that no longer fit, because indexing cannot be interrupted."""
    total = 0
    for document in documents:
        length = sum(len(page.text) for page in document.pages)
        if total + length > MAX_TOTAL_CHARACTERS:
            document.pages, document.error = [], TOO_LARGE_MESSAGE
        else:
            total += length


async def ingest_batch(
    session_id: UUID,
    files: list[tuple[str, bytes]],
) -> list[IngestedDocument]:
    """Parse the files in parallel, then index them one after the other.

    Returns a result for every file, including any that could not be read.
    """
    parsed = await parse_batch(files)
    _limit_total_text(parsed)
    try:
        return [
            await asyncio.to_thread(ingest_document, session_id, len(content), document)
            for (_, content), document in zip(files, parsed, strict=True)
        ]
    finally:
        await asyncio.to_thread(finish_ingest, session_id)
