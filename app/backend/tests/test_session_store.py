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


def test_a_full_store_refuses_new_files_and_keeps_live_sessions() -> None:
    store = SessionStore(max_total_bytes=10)
    session_id = uuid4()
    with store.reserved(6):
        store.add_payload(session_id, "a.pdf", b"123456")

    with pytest.raises(SessionStorageFullError), store.reserved(6):
        pytest.fail("the block must not run")

    assert store.payload(session_id, "a.pdf") == b"123456"
    with store.reserved(4):
        pass


def test_parallel_reservations_share_the_budget() -> None:
    store = SessionStore(max_total_bytes=10)

    with store.reserved(6), pytest.raises(SessionStorageFullError), store.reserved(6):
        pytest.fail("the block must not run")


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


def test_lifetime_starts_again_with_every_upload() -> None:
    store = SessionStore(max_total_bytes=10, ttl=timedelta(hours=1))
    session_id = uuid4()
    store.add_payload(session_id, "a.pdf", b"x")
    store._sessions[session_id].last_upload -= timedelta(minutes=59)

    store.add_payload(session_id, "b.pdf", b"y")
    store._sessions[session_id].last_upload -= timedelta(minutes=30)

    assert store.payload(session_id, "a.pdf") == b"x"
