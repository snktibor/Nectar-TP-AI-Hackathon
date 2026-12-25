"""In-memory store for the uploaded files of each audit session.

The shape stays close to what an object-store or database backed version would
expose, so the routing layer does not need to change. Sessions expire a fixed
time after their last upload and the total size is capped, because the data is
confidential and the process memory is finite. All methods run on the event loop,
so none of them needs a lock; ``session_lock`` serializes the longer operations of one session.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from uuid import UUID
from weakref import WeakValueDictionary

from app.models.schemas import DocumentRecord

SESSION_TTL = timedelta(hours=24)


class SessionStorageFullError(RuntimeError):
    """The file does not fit into the memory budget."""


@dataclass
class _Session:
    last_upload: datetime
    records: dict[str, DocumentRecord] = field(default_factory=dict)
    payloads: dict[str, bytes] = field(default_factory=dict)

    @property
    def size_bytes(self) -> int:
        return sum(len(payload) for payload in self.payloads.values())


class SessionStore:
    """Files and records per session, keyed by filename."""

    def __init__(self, *, max_total_bytes: int, ttl: timedelta = SESSION_TTL) -> None:
        self._sessions: dict[UUID, _Session] = {}
        self._locks: WeakValueDictionary[UUID, asyncio.Lock] = WeakValueDictionary()
        self._max_total_bytes = max_total_bytes
        self._reserved_bytes = 0
        self._ttl = ttl

    def session_lock(self, session_id: UUID) -> asyncio.Lock:
        """Lock that keeps ingest and deletion of the same session apart."""
        return self._locks.setdefault(session_id, asyncio.Lock())

    @contextmanager
    def reserved(self, incoming_bytes: int) -> Iterator[None]:
        """Reserve room for files that are stored before the block ends.

        Raises when they do not fit. Live sessions are never dropped to make
        room, otherwise any client could push out the documents of everyone else.
        """
        self.purge_expired()
        held = sum(session.size_bytes for session in self._sessions.values())
        if held + self._reserved_bytes + incoming_bytes > self._max_total_bytes:
            raise SessionStorageFullError("The document storage is full. Try again later.")
        self._reserved_bytes += incoming_bytes
        try:
            yield
        finally:
            self._reserved_bytes -= incoming_bytes

    def add_payload(self, session_id: UUID, filename: str, payload: bytes) -> None:
        """Keep the original bytes. A file of the same name is replaced.

        Call this inside ``reserved``, which enforces the memory budget.
        """
        session = self._live_session(session_id)
        if session is None:
            session = self._sessions[session_id] = _Session(last_upload=datetime.now(UTC))
        session.last_upload = datetime.now(UTC)
        session.payloads[filename] = payload

    def add_record(self, record: DocumentRecord) -> None:
        """Register a document. A re-upload under the same name replaces the old one."""
        session = self._live_session(record.session_id)
        if session is not None:
            session.records[record.filename] = record

    def payload(self, session_id: UUID, filename: str) -> bytes | None:
        session = self._live_session(session_id)
        return session.payloads.get(filename) if session else None

    def records(self, session_id: UUID) -> list[DocumentRecord]:
        session = self._live_session(session_id)
        if session is None:
            return []
        return sorted(session.records.values(), key=lambda record: record.uploaded_at)

    def delete(self, session_id: UUID) -> int:
        """Forget a session and return how many documents it held."""
        session = self._sessions.pop(session_id, None)
        return len(session.records) if session else 0

    def live_session_ids(self) -> frozenset[UUID]:
        return frozenset(
            sid for sid, session in self._sessions.items() if not self._is_expired(session)
        )

    def purge_expired(self) -> int:
        """Drop every session past its lifetime and return how many were dropped."""
        expired = [sid for sid, session in self._sessions.items() if self._is_expired(session)]
        for session_id in expired:
            del self._sessions[session_id]
        return len(expired)

    def _live_session(self, session_id: UUID) -> _Session | None:
        session = self._sessions.get(session_id)
        if session is not None and self._is_expired(session):
            del self._sessions[session_id]
            return None
        return session

    def _is_expired(self, session: _Session) -> bool:
        return datetime.now(UTC) - session.last_upload > self._ttl
