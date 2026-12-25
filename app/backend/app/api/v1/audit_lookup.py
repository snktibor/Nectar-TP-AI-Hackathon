"""Shared lookup of audit tasks and finished reports for the API endpoints."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status

from app.models.schemas import AuditReport, AuditStatus
from app.services.agent_orchestrator import get_audit_service
from app.services.audit_tasks import AuditTaskState


async def get_task_or_404(audit_task_id: UUID) -> AuditTaskState:
    state = await get_audit_service().get_task(audit_task_id)
    if state is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "AUDIT_TASK_NOT_FOUND",
                "message": f"No audit task with id={audit_task_id}.",
            },
        )
    return state


async def get_report_or_409(audit_task_id: UUID) -> AuditReport:
    """Return the report of a completed audit, or explain why there is none."""
    state = await get_task_or_404(audit_task_id)
    if state.status == AuditStatus.FAILED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "AUDIT_TASK_FAILED",
                "message": "Audit task failed; no report available.",
                "details": state.error.model_dump() if state.error else None,
            },
        )
    if state.status != AuditStatus.COMPLETED or state.report is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "AUDIT_NOT_READY",
                "message": (
                    f"Audit task is in state '{state.status.value}'. "
                    "Poll /status until it reaches 'completed'."
                ),
                "details": {"current_status": state.status.value, "progress": state.progress},
            },
        )
    return state.report
