"""One bad file must neither stop the batch nor keep the server busy."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.services import ingest_pipeline
from app.services.document_parser import TOO_LARGE_MESSAGE, PageContent, ParsedDocument


@pytest.fixture
def stored(monkeypatch) -> list[str]:
    """Names of the stored files. Storing ``bad.pdf`` fails."""
    names: list[str] = []

    def store(_session_id, _document_id, chunks, *, filename, doc_type):
        if filename == "bad.pdf":
            raise TypeError("confidential text")
        names.append(filename)
        return len(chunks)

    async def parse(files):
        return [ParsedDocument(name, [PageContent(1, body.decode())]) for name, body in files]

    monkeypatch.setattr(ingest_pipeline, "store_chunks", store)
    monkeypatch.setattr(ingest_pipeline, "finish_ingest", lambda _session_id: None)
    monkeypatch.setattr(ingest_pipeline, "parse_batch", parse)
    return names


@pytest.mark.asyncio
async def test_indexing_error_fails_only_that_file(stored, caplog) -> None:
    files = [("a.pdf", b"one"), ("bad.pdf", b"two"), ("c.pdf", b"three")]

    results = await ingest_pipeline.ingest_batch(uuid4(), files)

    assert [result.status for result in results] == ["success", "failed", "success"]
    assert stored == ["a.pdf", "c.pdf"]
    assert "confidential" not in (results[1].error or "") + caplog.text


@pytest.mark.asyncio
async def test_total_text_of_a_request_is_limited(stored, monkeypatch) -> None:
    monkeypatch.setattr(ingest_pipeline, "MAX_TOTAL_CHARACTERS", 10)
    files = [("a.pdf", b"x" * 6), ("b.pdf", b"x" * 6), ("c.pdf", b"x" * 4)]

    results = await ingest_pipeline.ingest_batch(uuid4(), files)

    assert [result.error for result in results] == [None, TOO_LARGE_MESSAGE, None]
    assert stored == ["a.pdf", "c.pdf"]
