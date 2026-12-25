"""Report endpoint for the enterprise PDF, which the frontend renders itself."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from app.api.v1.audit_lookup import get_report_or_409
from app.models.schemas import ApiResponse, EnterpriseReportPayload
from app.services.report_builder import build_enterprise_report_payload

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get(
    "/enterprise/{audit_task_id}",
    summary="Build dynamic enterprise report payload for the extended PDF template.",
)
async def get_enterprise_report_payload(
    audit_task_id: UUID,
) -> ApiResponse[EnterpriseReportPayload]:
    """Return computed report sections for the 20+ page frontend template."""
    report = await get_report_or_409(audit_task_id)
    return ApiResponse[EnterpriseReportPayload](
        success=True, data=build_enterprise_report_payload(report)
    )
