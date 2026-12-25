"""Audit resource endpoints — the asynchronous polling engine.

POST /start -> register a task, fire-and-forget background pipeline, return 202.
GET  /status/{id} -> low-cost polling endpoint for the frontend.
GET  /results/{id} -> final structured report (only available once COMPLETED).
"""

import logging
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, status

from app.api.v1.audit_lookup import get_report_or_409, get_task_or_404
from app.core.rate_limiter import limiter
from app.models.schemas import (
    ApiResponse,
    AuditReport,
    AuditStartRequest,
    AuditStartResponse,
    AuditStatus,
    AuditStatusResponse,
)
from app.services.agent_orchestrator import AuditConfigurationError, get_audit_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/audits", tags=["audits"])


@router.post(
    "/start",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Enqueue an audit pipeline run for a session.",
)
@limiter.limit("2/minute")
async def start_audit(
    request: Request,
    payload: AuditStartRequest,
    background_tasks: BackgroundTasks,
) -> ApiResponse[AuditStartResponse]:
    """Register a new task and schedule the background pipeline."""
    try:
        audit_service = get_audit_service()
    except AuditConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": exc.code, "message": str(exc)},
        ) from exc

    task_id = await audit_service.register_task(payload.session_id)

    # BackgroundTasks runs after the response is sent — perfect for
    # fire-and-forget LLM pipelines. For multi-worker deployments this should be
    # replaced by a real queue (Celery, Arq, RQ).
    background_tasks.add_task(audit_service.run_pipeline, task_id)

    logger.info(
        "audit accepted session_id=%s audit_task_id=%s", payload.session_id, task_id
    )
    return ApiResponse[AuditStartResponse](
        success=True,
        data=AuditStartResponse(
            audit_task_id=task_id,
            session_id=payload.session_id,
            status=AuditStatus.PENDING,
            accepted_at=datetime.now(UTC),
        ),
    )


@router.get(
    "/status/{audit_task_id}",
    summary="Poll the current status and progress of an audit task.",
)
async def get_audit_status(audit_task_id: UUID) -> ApiResponse[AuditStatusResponse]:
    state = await get_task_or_404(audit_task_id)
    return ApiResponse[AuditStatusResponse](
        success=True,
        data=AuditStatusResponse(
            audit_task_id=state.audit_task_id,
            session_id=state.session_id,
            status=state.status,
            progress=state.progress,
            stage=state.stage,
            started_at=state.started_at,
            updated_at=state.updated_at,
            error=state.error,
            agent_progress=dict(state.agent_progress),
        ),
    )


@router.get(
    "/results/{audit_task_id}",
    summary="Fetch the final structured audit report.",
)
async def get_audit_results(audit_task_id: UUID) -> ApiResponse[AuditReport]:
    return ApiResponse[AuditReport](success=True, data=await get_report_or_409(audit_task_id))
