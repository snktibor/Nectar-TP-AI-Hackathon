"""API hardening: headers, limits, sanitized errors and session isolation."""

from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api.v1.endpoints import documents
from app.core.rate_limiter import limiter
from app.core.settings import get_settings
from app.main import create_app
from app.models.schemas import IngestedDocument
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
