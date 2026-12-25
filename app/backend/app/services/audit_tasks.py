"""In-memory registry of audit tasks, shared by the real and the mock pipeline.

State is only touched from the event loop and no method awaits, so every
operation is atomic without a lock.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from app.models.schemas import AuditReport, AuditStatus, ErrorDetail

_MAX_TASKS = 200
_FINISHED = (AuditStatus.COMPLETED, AuditStatus.FAILED)


def _now() -> datetime:
    return datetime.now(UTC)


@dataclass
class AuditTaskState:
    """Mutable record of one audit run. The endpoints only read it."""

    audit_task_id: UUID
    session_id: UUID
    agent_progress: dict[str, str]
    status: AuditStatus = AuditStatus.PENDING
    progress: int = 0
    stage: str = "queued"
    started_at: datetime = field(default_factory=_now)
    updated_at: datetime = field(default_factory=_now)
    error: ErrorDetail | None = None
    report: AuditReport | None = None


class AuditTaskRegistry:
    """Task states by id. The oldest finished tasks are dropped beyond the cap."""

    def __init__(self, agent_ids: Iterable[str], *, max_tasks: int = _MAX_TASKS) -> None:
        self._agent_ids = tuple(agent_ids)
        self._max_tasks = max_tasks
        self._tasks: dict[UUID, AuditTaskState] = {}

    def register(self, session_id: UUID) -> UUID:
        self._drop_oldest_finished()
        task_id = uuid4()
        self._tasks[task_id] = AuditTaskState(
            audit_task_id=task_id,
            session_id=session_id,
            agent_progress=dict.fromkeys(self._agent_ids, "pending"),
        )
        return task_id

    def get(self, task_id: UUID) -> AuditTaskState | None:
        return self._tasks.get(task_id)

    def start(self, task_id: UUID, *, progress: int) -> AuditTaskState:
        """Move a pending task to IN_PROGRESS. Each task can be started once."""
        state = self._tasks.get(task_id)
        if state is None or state.status != AuditStatus.PENDING:
            raise ValueError(f"audit task {task_id} is not pending")
        state.status = AuditStatus.IN_PROGRESS
        state.stage = "dispatching_agents"
        state.progress = progress
        state.updated_at = _now()
        return state

    def finish(
        self,
        state: AuditTaskState,
        *,
        stage: str,
        report: AuditReport | None = None,
        error: ErrorDetail | None = None,
    ) -> None:
        """Close a task: FAILED when there is an error, COMPLETED otherwise."""
        state.status = AuditStatus.FAILED if error else AuditStatus.COMPLETED
        state.stage = stage
        state.progress = 100
        state.report = report
        state.error = error
        state.updated_at = _now()

    def mark_agent(
        self,
        state: AuditTaskState,
        agent_id: str,
        agent_status: str,
        *,
        add_progress: int = 0,
        max_progress: int = 95,
    ) -> None:
        state.agent_progress[agent_id] = agent_status
        if add_progress:
            state.progress = min(max_progress, state.progress + add_progress)
            state.stage = f"agent:{agent_id}:{agent_status}"
        state.updated_at = _now()

    def forget_session(self, session_id: UUID) -> int:
        """Drop the tasks and reports of a session, running ones included."""
        return self._drop(lambda state: state.session_id == session_id)

    def purge_expired(self, max_age: timedelta) -> int:
        """Drop tasks that were not updated for ``max_age``."""
        oldest_allowed = _now() - max_age
        return self._drop(lambda state: state.updated_at < oldest_allowed)

    def _drop(self, matches: Callable[[AuditTaskState], bool]) -> int:
        dropped = [task_id for task_id, state in self._tasks.items() if matches(state)]
        for task_id in dropped:
            del self._tasks[task_id]
        return len(dropped)

    def _drop_oldest_finished(self) -> None:
        surplus = len(self._tasks) - self._max_tasks + 1
        if surplus <= 0:
            return
        finished = [task_id for task_id, state in self._tasks.items() if state.status in _FINISHED]
        for task_id in finished[:surplus]:
            del self._tasks[task_id]
