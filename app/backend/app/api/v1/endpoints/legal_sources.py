"""Read-only endpoints for official legal source metadata and PDFs."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Query, status
from fastapi.responses import Response

from app.models.schemas import ApiResponse, LegalSource, LegalSourceCatalogResponse
from app.services.file_response import build_file_response
from app.services.legal_source_catalog import (
    LegalSourceCatalog,
    LegalSourceConfig,
    load_legal_source_catalog,
    to_public_source,
)

router = APIRouter(prefix="/legal-sources", tags=["legal-sources"])


@router.get(
    "",
    summary="List the pinned official legal source catalog.",
)
async def list_legal_sources(
    include_disabled: Annotated[
        bool,
        Query(description="Include catalog entries that are not indexed into legal RAG."),
    ] = True,
) -> ApiResponse[LegalSourceCatalogResponse]:
    catalog = load_legal_source_catalog()
    return ApiResponse[LegalSourceCatalogResponse](
        success=True,
        data=catalog.to_response(include_disabled=include_disabled),
    )


@router.get(
    "/{source_id}",
    summary="Return metadata for one official legal source.",
)
async def get_legal_source(source_id: str) -> ApiResponse[LegalSource]:
    catalog = load_legal_source_catalog()
    return ApiResponse[LegalSource](
        success=True, data=to_public_source(_source_or_404(catalog, source_id))
    )


@router.get(
    "/{source_id}/file",
    summary="Stream a pinned official legal source PDF for in-browser viewing.",
)
def download_legal_source_file(
    source_id: str,
    range_header: Annotated[str | None, Header(alias="Range")] = None,
) -> Response:
    catalog = load_legal_source_catalog()
    source = _source_or_404(catalog, source_id)
    file_path = catalog.resolve_local_path(source) if source.local_path else None
    if file_path is None or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "LEGAL_SOURCE_FILE_UNAVAILABLE",
                "message": "Legal source file is unavailable.",
            },
        )
    return build_file_response(
        file_path,
        file_path.name,
        "application/pdf",
        range_header,
        cache_control="private, max-age=300",
    )


def _source_or_404(catalog: LegalSourceCatalog, source_id: str) -> LegalSourceConfig:
    source = catalog.get_source(source_id)
    if source is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "LEGAL_SOURCE_NOT_FOUND", "message": "Legal source not found."},
        )
    return source
