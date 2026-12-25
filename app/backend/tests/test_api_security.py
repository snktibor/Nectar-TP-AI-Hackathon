"""API hardening: headers, limits, sanitized errors and session isolation."""

from __future__ import annotations

import asyncio
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api.v1.endpoints import documents
from app.core.rate_limiter import limiter
from app.core.settings import get_settings
from app.main import create_app
from app.models.schemas import IngestedDocument
from app.services import agent_orchestrator
from app.services.mock_agent_service import MockAgentService
from app.services.session_store import SessionStore

_PDF = b"%PDF-1.7 test"


@pytest.fixture
def client(monkeypatch):
    """App client with a fresh store, a stubbed pipeline and no vector database."""
    limiter.reset()
    monkeypatch.setattr(documents, "session_store", SessionStore(max_total_bytes=1_000_000))
    monkeypatch.setattr(documents, "delete_session_documents", lambda _session_id: 0)

    async def fake_ingest(_session_id, files):
        return [
            IngestedDocument(
                filename=name,
                size_bytes=len(payload),
                detected_type="invoice",
                confidence=0.9,
                page_count=1,
                chunk_count=1,
            )
            for name, payload in files
        ]

    monkeypatch.setattr(documents, "ingest_batch", fake_ingest)
    yield TestClient(create_app(), raise_server_exceptions=False)
    limiter.reset()


def _ingest(client: TestClient, session_id, *files: tuple[str, bytes]):
    return client.post(
        "/api/v1/documents/ingest",
        data={"session_id": str(session_id)},
        files=[("files", file) for file in files],
    )


def test_every_response_carries_security_headers(client) -> None:
    for path in ("/health", "/does-not-exist", "/api/v1/documents/not-a-uuid"):
        headers = client.get(path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["x-frame-options"] == "DENY"
        assert headers["cache-control"] == "no-store"


def test_foreign_origin_gets_no_cors_access(client) -> None:
    foreign = client.get("/health", headers={"Origin": "https://evil.example"})
    lookalike = client.get("/health", headers={"Origin": "http://localhost.evil.example"})
    local = client.get("/health", headers={"Origin": "http://localhost:5173"})

    assert "access-control-allow-origin" not in foreign.headers
    assert "access-control-allow-origin" not in lookalike.headers
    assert local.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_validation_errors_do_not_echo_the_input(client) -> None:
    response = client.post(
        "/api/v1/audits/start", json={"session_id": "x", "secret_field": "CONFIDENTIAL-VALUE"}
    )

    assert response.status_code == 422
    assert "CONFIDENTIAL-VALUE" not in response.text
    assert set(response.json()["error"]["details"]["errors"][0]) == {"loc", "msg", "type"}


def test_unhandled_errors_are_sanitized(client, monkeypatch) -> None:
    async def crash(_session_id, _files):
        raise RuntimeError("secret internal path C:/x")

    monkeypatch.setattr(documents, "ingest_batch", crash)

    response = _ingest(client, uuid4(), ("a.pdf", _PDF))

    assert response.status_code == 500
    assert response.headers["x-frame-options"] == "DENY"
    assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert "secret" not in response.text
    assert "RuntimeError" not in response.text


def test_rate_limit_uses_the_standard_envelope(client) -> None:
    responses = [_ingest(client, uuid4(), ("a.pdf", _PDF)) for _ in range(4)]

    assert [response.status_code for response in responses] == [200, 200, 200, 429]
    assert responses[-1].json()["error"]["code"] == "RATE_LIMITED"
    assert int(responses[-1].headers["retry-after"]) == 60


@pytest.mark.parametrize("declare_length", [True, False])
def test_oversized_body_is_refused(client, declare_length: bool) -> None:
    body = b'{"session_id": "' + b"a" * 100_000 + b'"}'
    content = body if declare_length else iter([body[:50_000], body[50_000:]])

    response = client.post(
        "/api/v1/audits/start", content=content, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 413
    assert response.json()["error"]["code"] == "REQUEST_TOO_LARGE"


def test_ingest_enforces_file_limits(client, monkeypatch) -> None:
    too_many = _ingest(client, uuid4(), *((f"{i}.pdf", _PDF) for i in range(11)))
    monkeypatch.setattr(get_settings(), "max_upload_bytes", 20)
    too_large = _ingest(client, uuid4(), ("a.pdf", _PDF + b"0" * 20))

    assert (too_many.status_code, too_many.json()["error"]["code"]) == (400, "TOO_MANY_FILES")
    assert (too_large.status_code, too_large.json()["error"]["code"]) == (413, "FILE_TOO_LARGE")


@pytest.mark.parametrize(
    ("files", "code"),
    [
        ([("a.pdf", b"<html>")], "INVALID_FILE_CONTENT"),
        ([("a.svg", b"<svg/>")], "UNSUPPORTED_FILE_TYPE"),
        ([("a.pdf", _PDF), ("dir/a.pdf", _PDF)], "DUPLICATE_FILENAME"),
        ([("good.pdf", _PDF), ("a.pdf", b"")], "EMPTY_FILE"),
    ],
)
def test_rejected_ingest_leaves_no_trace(client, files, code: str) -> None:
    session_id = uuid4()

    response = _ingest(client, session_id, *files)

    assert response.status_code == 400
    assert response.json()["error"]["code"] == code
    assert documents.session_store._sessions == {}


def test_files_are_private_to_their_session_until_deleted(client) -> None:
    owner, other = uuid4(), uuid4()
    assert _ingest(client, owner, ("../számla.pdf", _PDF)).status_code == 200
    path = "/api/v1/documents/{}/file/számla.pdf"

    listed = client.get(f"/api/v1/documents/{owner}").json()["data"]["documents"]
    assert [(doc["filename"], doc["document_type"]) for doc in listed] == [
        ("számla.pdf", "invoice")
    ]
    assert client.get(path.format(owner)).content == _PDF
    assert client.get(path.format(other)).status_code == 404

    deleted = client.delete(f"/api/v1/documents/{owner}")
    assert deleted.json()["data"] == {"session_id": str(owner), "deleted_documents": 1}
    assert client.get(path.format(owner)).status_code == 404
    assert client.delete(f"/api/v1/documents/{owner}").json()["data"]["deleted_documents"] == 0


@pytest.mark.parametrize(
    "filename",
    ["..%2F..%2Fapp%2Fmain.py", "..%5C..%5Crequirements.txt", "%2Fetc%2Fpasswd", "local"],
)
def test_download_cannot_leave_the_datasets(client, filename: str) -> None:
    response = client.get(f"/api/v1/documents/{uuid4()}/file/{filename}")

    assert response.status_code == 404


def test_rag_query_length_is_bounded(client) -> None:
    response = client.get("/api/v1/rag/legal/query", params={"q": "a" * 501})

    assert response.status_code == 422


def test_failed_replacement_keeps_the_earlier_version(client, monkeypatch) -> None:
    session_id = uuid4()
    assert _ingest(client, session_id, ("a.pdf", _PDF)).status_code == 200

    async def failing_ingest(_session_id, files):
        return [
            IngestedDocument(
                filename=name,
                size_bytes=len(payload),
                detected_type="unknown",
                confidence=0.0,
                page_count=0,
                chunk_count=0,
                status="failed",
                error="unreadable",
            )
            for name, payload in files
        ]

    monkeypatch.setattr(documents, "ingest_batch", failing_ingest)
    assert _ingest(client, session_id, ("a.pdf", b"%PDF-1.7 broken")).json()["data"]["failed"] == 1

    kept = client.get(f"/api/v1/documents/{session_id}/file/a.pdf")
    assert kept.content == _PDF
    assert kept.headers["cache-control"] == "no-store"


def test_full_storage_refuses_the_whole_batch(client, monkeypatch) -> None:
    monkeypatch.setattr(documents, "session_store", SessionStore(max_total_bytes=20))
    owner, other = uuid4(), uuid4()
    assert _ingest(client, owner, ("a.pdf", _PDF)).status_code == 200

    refused = _ingest(client, other, ("b.pdf", _PDF), ("c.pdf", _PDF))

    assert refused.status_code == 507
    assert refused.json()["error"]["code"] == "SESSION_STORAGE_FULL"
    assert client.get(f"/api/v1/documents/{other}").json()["data"]["total"] == 0
    assert client.get(f"/api/v1/documents/{owner}").json()["data"]["total"] == 1


@pytest.mark.asyncio
async def test_deletion_waits_for_a_running_ingest(client, monkeypatch) -> None:
    session_id = uuid4()
    parsing, deleted = asyncio.Event(), []

    async def slow_ingest(_session_id, _files):
        parsing.set()
        await asyncio.sleep(0.1)
        deleted.append("ingest finished")
        return []

    monkeypatch.setattr(documents, "ingest_batch", slow_ingest)
    monkeypatch.setattr(
        documents, "delete_session_documents", lambda _session_id: deleted.append("deleted") or 0
    )
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        ingest = asyncio.create_task(
            http.post(
                "/api/v1/documents/ingest",
                data={"session_id": str(session_id)},
                files=[("files", ("a.pdf", _PDF))],
            )
        )
        await parsing.wait()
        await http.delete(f"/api/v1/documents/{session_id}")
        assert (await ingest).status_code == 200

    assert deleted == ["ingest finished", "deleted"]


def test_deleting_a_session_drops_its_audit(client) -> None:
    session_id = uuid4()
    service = MockAgentService(total_seconds=0)
    task_id = asyncio.run(service.register_task(session_id))

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(agent_orchestrator, "get_audit_service", lambda: service)
        client.delete(f"/api/v1/documents/{session_id}")

    assert service.tasks.get(task_id) is None


def test_an_audit_started_during_the_deletion_is_dropped(client, monkeypatch) -> None:
    session_id = uuid4()
    service = MockAgentService(total_seconds=0)
    started = []

    def delete_while_an_audit_starts(_session_id) -> int:
        started.append(asyncio.run(service.register_task(session_id)))
        return 0

    monkeypatch.setattr(agent_orchestrator, "get_audit_service", lambda: service)
    monkeypatch.setattr(documents, "delete_session_documents", delete_while_an_audit_starts)
    client.delete(f"/api/v1/documents/{session_id}")

    assert service.tasks.get(started[0]) is None


def test_deletions_of_different_sessions_share_one_limit(client) -> None:
    codes = [client.delete(f"/api/v1/documents/{uuid4()}").status_code for _ in range(31)]

    assert codes == [200] * 30 + [429]


def test_a_failed_deletion_still_drops_the_audit(client, monkeypatch) -> None:
    forgotten = set()

    def fail(_session_id) -> int:
        raise OSError

    monkeypatch.setattr(documents, "forget_session_audits", forgotten.add)
    monkeypatch.setattr(documents, "delete_session_documents", fail)
    session_id = uuid4()

    assert client.delete(f"/api/v1/documents/{session_id}").status_code == 500
    assert forgotten == {session_id}


def test_unsatisfiable_range_reports_the_file_size(client) -> None:
    session_id = uuid4()
    _ingest(client, session_id, ("a.pdf", _PDF))

    response = client.get(
        f"/api/v1/documents/{session_id}/file/a.pdf", headers={"Range": "bytes=9999-"}
    )

    assert response.status_code == 416
    assert response.headers["content-range"] == f"bytes */{len(_PDF)}"
