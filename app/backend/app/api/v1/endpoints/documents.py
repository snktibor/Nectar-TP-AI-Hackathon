"""Document resource endpoints: upload, ingest, list, view and delete.

Original files are kept in memory per session (see ``session_store``) and their
vectors in per-document ChromaDB collections. Both expire after 24 hours, or
earlier when the client deletes the session.
"""

import asyncio
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, File, Form, Header, HTTPException, Request, UploadFile, status
from fastapi.responses import Response

from app.core.rate_limiter import limiter
from app.core.settings import BACKEND_ROOT, get_settings
from app.models.schemas import (
    ApiResponse,
    DocumentListResponse,
    DocumentRecord,
    DocumentType,
    DocumentUploadResponse,
    IngestedDocument,
    IngestResponse,
    SessionDeleteResponse,
)
from app.services.agent_orchestrator import forget_session_audits
from app.services.dataset_files import load_from_datasets
from app.services.file_response import build_file_response
from app.services.ingest_pipeline import ingest_batch
from app.services.session_store import SessionStorageFullError, SessionStore
from app.services.upload_validation import (
    InvalidUploadError,
    file_extension,
    sanitize_filename,
    validate_content,
)
from app.services.vector_store import delete_session_documents

_DATASETS_ROOT = BACKEND_ROOT / "datasets"
_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/documents", tags=["documents"])

session_store = SessionStore(max_total_bytes=get_settings().max_session_store_bytes)


async def _read_validated(file: UploadFile) -> tuple[str, bytes]:
    """Return the safe filename and content of an upload, or raise a 4xx error."""
    max_bytes = get_settings().max_upload_bytes
    try:
        filename = sanitize_filename(file.filename)
        # One byte over the limit is enough to know that the file is too large.
        payload = await file.read(max_bytes + 1)
        if len(payload) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail={
                    "code": "FILE_TOO_LARGE",
                    "message": f"File '{filename}' exceeds the {max_bytes} byte limit.",
                },
            )
        await asyncio.to_thread(validate_content, filename, payload)
    except InvalidUploadError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    return filename, payload


@contextmanager
def _reserved_storage(size_bytes: int) -> Iterator[None]:
    """Reserve room in the session store, or answer that it is full."""
    try:
        with session_store.reserved(size_bytes):
            yield
    except SessionStorageFullError as exc:
        raise HTTPException(
            status_code=status.HTTP_507_INSUFFICIENT_STORAGE,
            detail={"code": "SESSION_STORAGE_FULL", "message": str(exc)},
        ) from exc


@router.post(
    "/upload",
    response_model=ApiResponse[DocumentUploadResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Upload a transfer-pricing document for a session.",
)
@limiter.limit("5/minute")
async def upload_document(
    request: Request,
    session_id: UUID = Form(..., description="Session UUID this upload belongs to."),
    document_type: DocumentType = Form(..., description="Logical document category."),
    file: UploadFile = File(..., description="PDF or DOCX file."),
) -> ApiResponse[DocumentUploadResponse]:
    """Store one file under a category chosen by the client, without ingesting it."""
    filename, payload = await _read_validated(file)
    with _reserved_storage(len(payload)):
        session_store.add_payload(session_id, filename, payload)

    record = DocumentRecord(
        document_id=uuid4(),
        session_id=session_id,
        document_type=document_type,
        filename=filename,
        size_bytes=len(payload),
        uploaded_at=datetime.now(UTC),
    )
    session_store.add_record(record)
    logger.info(
        "document uploaded session_id=%s document_id=%s type=%s size=%d",
        session_id,
        record.document_id,
        document_type.value,
        record.size_bytes,
    )
    return ApiResponse[DocumentUploadResponse](
        success=True, data=DocumentUploadResponse(**record.model_dump())
    )


@router.get(
    "/{session_id}",
    response_model=ApiResponse[DocumentListResponse],
    summary="List all documents uploaded for a session.",
)
async def list_documents(session_id: UUID) -> ApiResponse[DocumentListResponse]:
    """Return every document tied to `session_id` (empty list if none)."""
    documents = session_store.records(session_id)
    return ApiResponse[DocumentListResponse](
        success=True,
        data=DocumentListResponse(
            session_id=session_id, documents=documents, total=len(documents)
        ),
    )


@router.delete(
    "/{session_id}",
    summary="Delete the files, records and vectors of a session.",
)
@limiter.limit("30/minute")
async def delete_session(request: Request, session_id: UUID) -> ApiResponse[SessionDeleteResponse]:
    """Remove a session. Deleting an unknown session is a no-op.

    A running ingest finishes first, so that it cannot store anything afterwards.
    """
    async with session_store.session_lock(session_id):
        stored = session_store.delete(session_id)
        try:
            forget_session_audits(session_id)
            indexed = await asyncio.to_thread(delete_session_documents, session_id)
        finally:
            # Again, because an audit can be started while the vectors are deleted.
            forget_session_audits(session_id)
    logger.info(
        "session deleted session_id=%s records=%d collections=%d", session_id, stored, indexed
    )
    return ApiResponse[SessionDeleteResponse](
        success=True,
        data=SessionDeleteResponse(
            session_id=session_id, deleted_documents=max(stored, indexed)
        ),
    )


@router.post(
    "/ingest",
    response_model=ApiResponse[IngestResponse],
    status_code=status.HTTP_200_OK,
    summary="Batch ingest documents: parse, classify, chunk, and vectorize.",
)
@limiter.limit("3/minute")
async def ingest_documents(
    request: Request,
    session_id: Annotated[UUID, Form(description="Session UUID for this ingest batch.")],
    files: list[UploadFile] = File(..., description="PDF or DOCX files to ingest."),
) -> ApiResponse[IngestResponse]:
    """Accept multiple files, run the full ingest pipeline, return classification results."""
    max_files = get_settings().max_ingest_files
    if len(files) > max_files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "TOO_MANY_FILES",
                "message": f"At most {max_files} files can be ingested in one request.",
            },
        )

    # Validate the whole batch first, so that a rejected request leaves no trace.
    payloads: dict[str, bytes] = {}
    for file in files:
        filename, payload = await _read_validated(file)
        if filename in payloads:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "DUPLICATE_FILENAME",
                    "message": f"File name '{filename}' occurs more than once.",
                },
            )
        payloads[filename] = payload
    with _reserved_storage(sum(map(len, payloads.values()))):
        async with session_store.session_lock(session_id):
            results = await ingest_batch(session_id, list(payloads.items()))
            succeeded = [document for document in results if document.status == "success"]
            _register(session_id, succeeded, payloads)

    response = IngestResponse(
        session_id=session_id,
        total_files=len(results),
        processed=len(succeeded),
        failed=len(results) - len(succeeded),
        documents=results,
    )
    logger.info(
        "Ingest complete session_id=%s total=%d processed=%d failed=%d",
        session_id,
        response.total_files,
        response.processed,
        response.failed,
    )
    return ApiResponse[IngestResponse](success=True, data=response)


@router.get(
    "/{session_id}/file/{filename:path}",
    summary="Stream the original uploaded file bytes for in-browser viewing.",
)
async def download_document(
    session_id: UUID,
    filename: str,
    range_header: Annotated[str | None, Header(alias="Range")] = None,
) -> Response:
    """Return the raw bytes of a previously ingested file so the UI can render it.

    Falls back to the on-disk datasets/ folder so evidence chunks from the mock
    pipeline resolve even when the file was never explicitly uploaded in this session.
    """
    payload = session_store.payload(session_id, filename)
    if payload is None:
        payload = load_from_datasets(_DATASETS_ROOT, filename)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "FILE_NOT_FOUND", "message": "No such file in this session."},
        )

    media_type = _MEDIA_TYPES.get(file_extension(filename), "application/octet-stream")
    return build_file_response(
        payload, filename, media_type, range_header, cache_control="no-store"
    )


def _register(
    session_id: UUID, documents: list[IngestedDocument], payloads: dict[str, bytes]
) -> None:
    """Keep the files that were indexed.

    A file that could not be read is not kept, so an earlier version of it stays
    in place together with its record and vectors.
    """
    for document in documents:
        session_store.add_payload(session_id, document.filename, payloads[document.filename])
        session_store.add_record(
            DocumentRecord(
                document_id=document.document_id,
                session_id=session_id,
                document_type=_map_doc_type(document.detected_type),
                filename=document.filename,
                size_bytes=document.size_bytes,
                uploaded_at=datetime.now(UTC),
            )
        )


def _map_doc_type(detected: str) -> DocumentType:
    """Map a classifier label to a DocumentType. Labels without one become OTHER."""
    try:
        return DocumentType(detected)
    except ValueError:
        return DocumentType.OTHER
