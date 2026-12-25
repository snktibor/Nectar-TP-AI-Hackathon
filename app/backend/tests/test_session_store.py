"""Session store: lifetime, memory budget and deletion."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from app.models.schemas import DocumentRecord, DocumentType
from app.services.session_store import SessionStorageFullError, SessionStore


def _record(session_id: UUID, filename: str = "a.pdf") -> DocumentRecord:
    return DocumentRecord(
        document_id=uuid4(),
        session_id=session_id,
        document_type=DocumentType.CONTRACT,
        filename=filename,
        size_bytes=1,
        uploaded_at=datetime.now(UTC),
    )


def test_reading_an_unknown_session_does_not_create_it() -> None:
    store = SessionStore(max_total_bytes=10)

    assert store.records(uuid4()) == []
    assert store.payload(uuid4(), "a.pdf") is None
    assert store._sessions == {}


def test_expired_sessions_are_gone_even_before_the_purge() -> None:
    store = SessionStore(max_total_bytes=10, ttl=timedelta(seconds=-1))
    session_id = uuid4()
    store.add_payload(session_id, "a.pdf", b"x")

    assert store.payload(session_id, "a.pdf") is None

    store.add_payload(session_id, "a.pdf", b"x")
    assert store.purge_expired() == 1
    assert store.purge_expired() == 0


def test_oldest_session_is_evicted_when_the_budget_is_full() -> None:
    store = SessionStore(max_total_bytes=10)
    old, new = uuid4(), uuid4()
    store.add_payload(old, "a.pdf", b"123456")
    store.add_payload(new, "b.pdf", b"123456")

    assert store.payload(old, "a.pdf") is None
    assert store.payload(new, "b.pdf") == b"123456"


def test_a_session_cannot_exceed_the_budget_alone() -> None:
    store = SessionStore(max_total_bytes=10)
    session_id = uuid4()
    store.add_payload(session_id, "a.pdf", b"123456")

    with pytest.raises(SessionStorageFullError):
        store.add_payload(session_id, "b.pdf", b"123456")
    # Replacing the same file frees its old size first.
    store.add_payload(session_id, "a.pdf", b"1234567890")
    assert store.payload(session_id, "a.pdf") == b"1234567890"


def test_delete_forgets_records_and_files() -> None:
    store = SessionStore(max_total_bytes=10)
    session_id = uuid4()
    store.add_payload(session_id, "a.pdf", b"x")
    store.add_record(_record(session_id))
    store.add_record(_record(session_id))  # Same name: replaces the first one.

    assert len(store.records(session_id)) == 1
    assert store.delete(session_id) == 1
    assert store.delete(session_id) == 0
    assert store.payload(session_id, "a.pdf") is None
