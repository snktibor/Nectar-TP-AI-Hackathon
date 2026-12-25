"""Real multi-agent audit orchestrator.

Fans out the specialist agents via `asyncio.gather`, isolates per-agent failures,
and aggregates findings into the standard `AuditReport`. The audit completes when
at least one agent succeeded; the failing ones leave error rows in `agent_runs`.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Protocol, runtime_checkable
from uuid import UUID

from app.agents import AGENT_CLASSES, DocumentTypeAgent, RagService
from app.core.logging import crash_report
from app.core.settings import Settings, get_settings
from app.models.schemas import (
    AgentRunResult,
    AuditReport,
    AuditStatus,
    BenchmarkRisk,
    ConsistencyError,
    ErrorDetail,
    MissingElement,
    RiskSeverity,
)
from app.services.audit_tasks import AuditTaskRegistry, AuditTaskState
from app.services.llm_client import LlmClient

logger = logging.getLogger("nectar.orchestrator")


class AuditConfigurationError(RuntimeError):
    """Raised when the selected audit mode cannot run with current settings."""

    def __init__(self, message: str, *, code: str = "AUDIT_CONFIGURATION_ERROR") -> None:
        super().__init__(message)
        self.code = code


# ---------------------------------------------------------------------------
# Audit service Protocol — both this orchestrator and the mock satisfy it.
# ---------------------------------------------------------------------------


@runtime_checkable
class AuditService(Protocol):
    @property
    def tasks(self) -> AuditTaskRegistry: ...

    async def register_task(self, session_id: UUID) -> UUID: ...
    async def get_task(self, task_id: UUID) -> AuditTaskState | None: ...
    async def run_pipeline(self, task_id: UUID) -> None: ...


# ---------------------------------------------------------------------------
# Orchestrator.
# ---------------------------------------------------------------------------


_DISPATCH_WEIGHT = 5
_FINALIZE_WEIGHT = 5


class AgentOrchestrator:
    """Runs every specialist agent of an audit and collects their findings."""

    def __init__(
        self,
        llm: LlmClient | None = None,
        rag: RagService | None = None,
        settings: Settings | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._llm = llm or LlmClient(self._settings)
        self._rag = rag or _resolve_rag_service()
        self._tasks = AuditTaskRegistry(cls.agent_id for cls in AGENT_CLASSES)
        # Limits how many agents call the LLM API at the same time so we stay
        # below the Anthropic rate limit and avoid cascading 429 → timeout chains.
        self._api_sem = asyncio.Semaphore(self._settings.agent_max_concurrency)

    # ---- Public API --------------------------------------------------

    async def register_task(self, session_id: UUID) -> UUID:
        task_id = self._tasks.register(session_id)
        logger.info(
            "audit task registered task_id=%s session_id=%s mode=real",
            task_id,
            session_id,
        )
        return task_id

    async def get_task(self, task_id: UUID) -> AuditTaskState | None:
        return self._tasks.get(task_id)

    @property
    def tasks(self) -> AuditTaskRegistry:
        return self._tasks

    async def run_pipeline(self, task_id: UUID) -> None:
        state = self._tasks.start(task_id, progress=_DISPATCH_WEIGHT)
        per_agent_weight = (100 - _DISPATCH_WEIGHT - _FINALIZE_WEIGHT) // max(len(AGENT_CLASSES), 1)

        # Each agent acquires the semaphore before calling the LLM, so at most
        # `agent_max_concurrency` agents hit the API simultaneously.  All agents
        # are still scheduled as asyncio Tasks (they can do RAG / preprocessing
        # in parallel); only the LLM call itself is gated.
        async def _run_one(cls: type[DocumentTypeAgent]) -> AgentRunResult:
            agent = cls(llm=self._llm, rag=self._rag, settings=self._settings)
            self._tasks.mark_agent(state, agent.agent_id, "running")
            logger.info("agent starting agent_id=%s", agent.agent_id)
            try:
                async with self._api_sem:
                    result = await asyncio.wait_for(
                        agent.run(state.session_id),
                        timeout=self._settings.agent_timeout_s,
                    )
            except TimeoutError:
                logger.warning("agent timed out agent_id=%s", agent.agent_id)
                result = _synthetic_failure(
                    agent_cls=cls,
                    settings=self._settings,
                    code="AGENT_TIMEOUT",
                    message=f"Agent exceeded {self._settings.agent_timeout_s}s timeout.",
                    status="timeout",
                )
            # Surface as telemetry, do not crash the whole audit.
            except Exception as exc:
                logger.error("agent crashed agent_id=%s: %s", agent.agent_id, crash_report(exc))
                result = _synthetic_failure(
                    agent_cls=cls,
                    settings=self._settings,
                    code="AGENT_EXCEPTION",
                    message="The agent stopped because of an unexpected error.",
                    status="error",
                )
            n_consistency = len(result.consistency_errors)
            n_benchmark = len(result.benchmark_risks)
            n_missing = len(result.missing_elements)
            n_total = n_consistency + n_benchmark + n_missing
            err_code = result.error.code if result.error else None
            logger.info(
                "agent finished agent_id=%s status=%s findings=%d (cons=%d bench=%d miss=%d) "
                "tool_calls=%d in_tok=%d out_tok=%d cache_r=%d cache_c=%d error=%s",
                agent.agent_id,
                result.status,
                n_total,
                n_consistency,
                n_benchmark,
                n_missing,
                result.tool_calls,
                result.input_tokens,
                result.output_tokens,
                result.cache_read_tokens,
                result.cache_creation_tokens,
                err_code,
            )
            self._tasks.mark_agent(
                state,
                agent.agent_id,
                result.status,
                add_progress=per_agent_weight,
                max_progress=100 - _FINALIZE_WEIGHT,
            )
            return result

        tasks = [asyncio.create_task(_run_one(cls)) for cls in AGENT_CLASSES]
        results = await asyncio.gather(*tasks)

        # Aggregate.
        report = _aggregate_report(state, results)
        successful = sum(1 for r in results if r.status == "ok")
        # An agent that hit the iteration cap with TOOL_ITER_CAP still
        # contributes validated findings; treat the audit as completed if
        # ANY agent recorded a finding, even partially.
        total_findings = (
            len(report.consistency_errors)
            + len(report.benchmark_risks)
            + len(report.missing_elements)
        )
        if successful == 0 and total_findings == 0:
            self._tasks.finish(
                state,
                stage="all_agents_failed",
                report=report,
                error=ErrorDetail(
                    code="ALL_AGENTS_FAILED",
                    message="No specialist agent produced findings.",
                ),
            )
            logger.error("audit failed task_id=%s — all agents errored or timed out", task_id)
            self._save_report(report, AuditStatus.FAILED)
            return

        self._tasks.finish(state, stage="done", report=report)
        # Per-agent finding count makes "1/6 agents work" debugging trivial.
        per_agent_summary = ", ".join(
            f"{r.agent_id}={r.status}/"
            f"{len(r.consistency_errors) + len(r.benchmark_risks) + len(r.missing_elements)}"
            for r in results
        )
        logger.info(
            "audit completed task_id=%s ok=%d/%d findings=%d (cons=%d bench=%d miss=%d) [%s]",
            task_id,
            successful,
            len(results),
            total_findings,
            len(report.consistency_errors),
            len(report.benchmark_risks),
            len(report.missing_elements),
            per_agent_summary,
        )
        self._save_report(report, AuditStatus.COMPLETED)

    def _save_report(self, report: AuditReport, audit_status: AuditStatus) -> None:
        """Write the report to disk, unless its session was deleted during the audit."""
        if self._tasks.get(report.audit_task_id) is not None:
            _dump_report_to_disk(
                report=report,
                target_dir=self._settings.audit_report_dir,
                audit_status=audit_status,
            )


# ---------------------------------------------------------------------------
# Helpers.
# ---------------------------------------------------------------------------


def _dump_report_to_disk(
    report: AuditReport,
    target_dir: Path | None,
    audit_status: AuditStatus,
) -> None:
    """Persist a completed audit report as a timestamped JSON file.

    Filename pattern: ``audit_<YYYY-MM-DD_HH-MM-SS>_<task_id_first8>.json``.
    Hungarian text is preserved (``ensure_ascii=False``) so the file is
    immediately human-readable. Write failures are logged but never raised —
    the audit must complete even if disk persistence fails.
    """
    if target_dir is None:
        return
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(UTC).strftime("%Y-%m-%d_%H-%M-%S")
        short_id = str(report.audit_task_id)[:8]
        path = target_dir / f"audit_{ts}_{short_id}.json"
        envelope = {
            "audit_status": audit_status.value,
            "report": report.model_dump(mode="json"),
        }
        with path.open("w", encoding="utf-8") as fh:
            json.dump(envelope, fh, ensure_ascii=False, indent=2)
        logger.info("audit report saved path=%s", path)
    except Exception as exc:
        logger.warning(
            "failed to save audit report to %s: error=%s",
            target_dir,
            type(exc).__name__,
        )


def _synthetic_failure(
    agent_cls: type[DocumentTypeAgent],
    settings: Settings,
    code: str,
    message: str,
    status: str,
) -> AgentRunResult:
    """Build an `AgentRunResult` for an agent that crashed or timed out."""
    now = datetime.now(UTC)
    return AgentRunResult(
        agent_id=agent_cls.agent_id,
        doc_type_scope=agent_cls.doc_type,
        prompt_version=agent_cls.prompt_version,
        model=settings.model_doc_agent,
        started_at=now,
        finished_at=now,
        status=status,  # type: ignore[arg-type]  # constrained Literal upstream
        error=ErrorDetail(code=code, message=message),
    )


def _aggregate_report(state: AuditTaskState, results: list[AgentRunResult]) -> AuditReport:
    """Flatten findings from agent runs into the canonical report.

    Findings from agents that hit the tool-iteration cap are still included:
    each finding was validated by `record_finding`'s schema check at the moment
    it was recorded, so the cap is a *budget* exhaustion, not a correctness
    failure. Only hard failures (timeout, unhandled exception) are excluded
    from the aggregate, since those agent states are unreliable.
    """
    INCLUDE_STATUSES = {"ok", "error"}  # "error" carries TOOL_ITER_CAP partials
    consistency: list[ConsistencyError] = []
    benchmark: list[BenchmarkRisk] = []
    missing: list[MissingElement] = []
    for r in results:
        if r.status not in INCLUDE_STATUSES:
            continue
        # Skip error-status agents whose error is unrelated to budget exhaustion —
        # exceptions during validation may have left findings half-built.
        if r.status == "error" and r.error and r.error.code != "TOOL_ITER_CAP":
            continue
        consistency.extend(r.consistency_errors)
        benchmark.extend(r.benchmark_risks)
        missing.extend(r.missing_elements)

    summary = (
        f"{sum(1 for r in results if r.status == 'ok')}/{len(results)} agents succeeded; "
        f"{len(consistency)} consistency, {len(benchmark)} benchmark, "
        f"{len(missing)} completeness findings."
    )

    return AuditReport(
        audit_task_id=state.audit_task_id,
        session_id=state.session_id,
        generated_at=datetime.now(UTC),
        consistency_errors=consistency,
        benchmark_risks=benchmark,
        missing_elements=missing,
        # Final NAV-oriented risk scoring is owned by the future aggregator agent.
        # Until then, surface a deterministic placeholder so the contract holds.
        overall_risk=RiskSeverity.MEDIUM,
        summary=summary,
        agent_runs=results,
    )


def _resolve_rag_service() -> RagService:
    """Return the RagService singleton.

    Imported lazily so this module can be imported in test environments where
    chromadb is unavailable; tests inject FakeRagService directly via the
    AgentOrchestrator constructor and never call this function.
    """
    from app.services.rag_service import rag_service as _rag

    return _rag


# ---------------------------------------------------------------------------
# Module-level singleton + factory.
# ---------------------------------------------------------------------------


_orchestrator: AgentOrchestrator | None = None


def get_audit_service() -> AuditService:
    """Return the active audit service.

    Selection rule: `settings.use_real_agents` decides between the real
    `AgentOrchestrator` (specialist agents, real LLM) and the
    `mock_agent_service` (synthetic findings, no LLM). The choice is taken
    once per process; toggling at runtime is intentionally not supported.
    """
    settings = get_settings()
    if settings.use_real_agents:
        if not settings.has_anthropic_credentials:
            raise AuditConfigurationError(
                "Real audit agents require NECTAR_ANTHROPIC_API_KEY or "
                "ANTHROPIC_API_KEY. Set NECTAR_USE_REAL_AGENTS=false to run "
                "the deterministic mock pipeline without external LLM calls."
            )
        global _orchestrator  # noqa: PLW0603 - lazy process-wide singleton
        if _orchestrator is None:
            _orchestrator = AgentOrchestrator(settings=settings)
        return _orchestrator

    from app.services.mock_agent_service import mock_agent_service

    return mock_agent_service


def forget_session_audits(session_id: UUID) -> int:
    """Drop the in-memory audit tasks and reports of a session."""
    try:
        return get_audit_service().tasks.forget_session(session_id)
    except AuditConfigurationError:  # No service was ever started, so nothing is held.
        return 0


def purge_expired_audits(max_age: timedelta) -> int:
    """Drop in-memory audit tasks and reports older than ``max_age``."""
    try:
        return get_audit_service().tasks.purge_expired(max_age)
    except AuditConfigurationError:
        return 0
