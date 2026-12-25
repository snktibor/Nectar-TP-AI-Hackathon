"""Audit task registry: lifecycle rules and bounded memory."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest

from app.models.schemas import AuditStatus, ErrorDetail
from app.services.audit_tasks import AuditTaskRegistry
from app.services.mock_agent_service import MockAgentService


def test_a_task_can_only_be_started_once() -> None:
    registry = AuditTaskRegistry(["agent"])
    task_id = registry.register(uuid4())
    registry.start(task_id, progress=5)

    with pytest.raises(ValueError):
        registry.start(task_id, progress=5)
    with pytest.raises(ValueError):
        registry.start(uuid4(), progress=5)


def test_oldest_finished_tasks_are_dropped_but_running_ones_are_kept() -> None:
    registry = AuditTaskRegistry(["agent"], max_tasks=2)
    running = registry.register(uuid4())
    registry.start(running, progress=5)
    finished = registry.register(uuid4())
    state = registry.start(finished, progress=5)
    registry.finish(state, stage="error", error=ErrorDetail(code="X", message="x"))

    latest = registry.register(uuid4())

    assert registry.get(finished) is None
    assert registry.get(running) is not None
    assert registry.get(latest) is not None


@pytest.mark.asyncio
async def test_mock_pipeline_completes_with_cited_findings() -> None:
    service = MockAgentService(total_seconds=0)
    task_id = await service.register_task(uuid4())

    await service.run_pipeline(task_id)

    state = await service.get_task(task_id)
    assert state is not None and state.report is not None
    assert state.status == AuditStatus.COMPLETED
    assert state.progress == 100
    findings = [
        *state.report.consistency_errors,
        *state.report.benchmark_risks,
        *state.report.missing_elements,
    ]
    assert len(findings) == 9
    assert all(f.attribution and f.attribution.evidence_chunks for f in findings)


@pytest.mark.asyncio
async def test_mock_pipeline_failure_hides_the_exception(monkeypatch) -> None:
    service = MockAgentService(total_seconds=0)
    monkeypatch.setattr(service, "_build_mock_report", lambda *_: 1 / 0)
    task_id = await service.register_task(uuid4())

    await service.run_pipeline(task_id)

    state = await service.get_task(task_id)
    assert state is not None and state.error is not None
    assert state.status == AuditStatus.FAILED
    assert "ZeroDivisionError" not in state.error.model_dump_json()


def test_tasks_are_dropped_with_their_session_and_by_age() -> None:
    registry = AuditTaskRegistry(["agent"])
    session_id = uuid4()
    running = registry.register(session_id)
    registry.start(running, progress=5)
    other = registry.register(uuid4())

    assert registry.forget_session(session_id) == 1
    assert registry.get(running) is None
    assert registry.purge_expired(timedelta(hours=24)) == 0
    assert registry.purge_expired(timedelta(seconds=-1)) == 1
    assert registry.get(other) is None
