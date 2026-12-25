"""Deleted documents must not stay readable in the files of the vector store."""

from __future__ import annotations

import struct
from datetime import timedelta
from threading import Event, Thread
from time import sleep
from uuid import UUID, uuid4

import pytest
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings

from app.core.settings import get_settings
from app.services import child_process, store_cleanup, store_worker, vector_store
from app.services.chroma_client import create_persistent_chroma_client
from app.services.chunker import TextChunk, chunk_document
from app.services.retention import purge_expired_data
from app.services.session_store import SessionStore

# The full-text index stores groups of three characters. "жqx" occurs nowhere else.
_MARKER = "TITKOS-ADAT-4711 жqx"
_INDEX_ENTRY = "жqx"


class _ConstantEmbedding(EmbeddingFunction[Documents]):
    def __init__(self) -> None:
        """Nothing to configure."""

    def __call__(self, input: Documents) -> Embeddings:
        return [[1.0, float(len(text) % 7), 2.0] for text in input]  # type: ignore[misc]


@pytest.fixture
def store(monkeypatch, tmp_path):
    monkeypatch.setattr(get_settings(), "chroma_path", tmp_path)
    monkeypatch.setattr(vector_store, "get_embedding_function", _ConstantEmbedding)
    return tmp_path


def _store(session_id: UUID, marker: str, filename: str = "a.pdf") -> UUID:
    document_id = uuid4()
    text = "\n\n".join(f"{marker} {index} " + "szöveg " * 100 for index in range(40))
    chunks = chunk_document([(1, text)], filename, "contract")
    vector_store.store_chunks(
        session_id, document_id, chunks, filename=filename, doc_type="contract"
    )
    vector_store.finish_ingest(session_id)
    return document_id


def _is_on_disk(store, marker: str) -> bool:
    return any(
        marker.encode() in path.read_bytes() for path in store.rglob("*") if path.is_file()
    )


def test_deleted_text_is_erased_from_disk(store) -> None:
    deleted, kept = uuid4(), uuid4()
    _store(deleted, _MARKER)
    kept_document = _store(kept, "MARADO-ADAT")
    assert _is_on_disk(store, _MARKER)

    assert vector_store.delete_session_documents(deleted) == 1

    assert not _is_on_disk(store, _MARKER)
    assert not _is_on_disk(store, _INDEX_ENTRY)
    collection = create_persistent_chroma_client().get_collection(
        vector_store.document_collection_name(kept_document),
        embedding_function=_ConstantEmbedding(),
    )
    assert vector_store._dense_hits(collection, "MARADO-ADAT", 3)


def test_vectors_of_deleted_documents_are_erased(store) -> None:
    session_id = uuid4()
    _store(session_id, _MARKER)
    unrelated = store / str(uuid4())
    unrelated.mkdir()
    (unrelated / "notes.txt").write_text("not a vector folder")
    assert len([path for path in store.iterdir() if path.is_dir()]) == 2

    vector_store.delete_session_documents(session_id)

    # Windows keeps the emptied files until ChromaDB closes them.
    left = [path for path in store.rglob("*") if path.is_file() and path.stat().st_size]
    assert {path.name for path in left} == {"chroma.sqlite3", "notes.txt"}


@pytest.mark.parametrize("chunk_count", [1, 2, 3, 40, 101])
def test_vector_files_hold_no_memory_of_other_documents(store, chunk_count: int) -> None:
    chunks = [
        TextChunk(chunk_id=f"{index}", text=f"szöveg {index}", file_name="a.pdf",
                  doc_type="contract", chapter_or_page="page_1", chunk_index=index,
                  char_start=0, char_end=8)
        for index in range(chunk_count)
    ]
    # ChromaDB reuses freed memory, so the leftovers only show up after earlier work.
    _store(uuid4(), _MARKER)
    session_id, document_id = uuid4(), uuid4()
    vector_store.store_chunks(
        session_id, document_id, chunks, filename="a.pdf", doc_type="contract"
    )
    vector_store.finish_ingest(session_id)

    headers = list(store.glob("*/header.bin"))
    assert len(headers) == 2
    stored = []
    for header in headers:
        _, _, used, size = struct.unpack_from("<4Q", header.read_bytes(), 4)
        stored.append(used)
        assert not any((header.parent / "data_level0.bin").read_bytes()[used * size :])
        assert not any((header.parent / "length.bin").read_bytes()[used * 4 :])
    assert chunk_count in stored  # None of them waits in memory only.
    collection = create_persistent_chroma_client().get_collection(
        vector_store.document_collection_name(document_id),
        embedding_function=_ConstantEmbedding(),
    )
    wanted = min(chunk_count, 10)
    assert len(vector_store._dense_hits(collection, "szöveg", wanted)) == wanted


def test_unknown_vector_file_format_is_reported(tmp_path) -> None:
    (tmp_path / "header.bin").write_bytes(bytes(4) + struct.pack("<4Q", 0, 1, 5, 16))
    (tmp_path / "data_level0.bin").write_bytes(b"x")

    with pytest.raises(RuntimeError, match="unknown format"):
        store_worker._blank_unused_space(tmp_path)


def test_a_locked_vector_folder_does_not_keep_the_others(store, monkeypatch) -> None:
    folders = [store / str(UUID(int=number)) for number in range(3)]
    for folder in folders:
        folder.mkdir()
        (folder / "data_level0.bin").write_bytes(b"vector")
    erase = store_worker._erase_folder

    def erase_unless_locked(folder) -> None:
        if folder == folders[0]:
            raise PermissionError
        erase(folder)

    _store(uuid4(), _MARKER)
    with monkeypatch.context() as patch:
        patch.setattr(store_worker, "_erase_folder", erase_unless_locked)
        with pytest.raises(OSError, match="1 vector folders"):
            store_worker.erase(store / "chroma.sqlite3")
    assert [folder.exists() for folder in folders] == [True, False, False]

    store_worker.erase(store / "chroma.sqlite3")
    assert not folders[0].exists()


def test_failed_cleanup_is_logged_and_repeated(store, monkeypatch, caplog) -> None:
    session_id = uuid4()
    _store(session_id, _MARKER)
    with monkeypatch.context() as patch:
        patch.setattr(store_cleanup, "_DATABASE_NAME", "broken.sqlite3")
        (store / "broken.sqlite3").write_bytes(b"no database " * 100)
        assert vector_store.delete_session_documents(session_id) == 1
    assert "store cleanup failed: task=erase error=DatabaseError" in caplog.text
    assert _is_on_disk(store, _MARKER)

    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 0
    assert not _is_on_disk(store, _MARKER)


def _refuse_to_start(*_args, **_kwargs):
    raise BlockingIOError


def test_a_cleanup_that_cannot_start_is_repeated(store, monkeypatch) -> None:
    session_id = uuid4()
    _store(session_id, _MARKER)
    with monkeypatch.context() as patch:
        patch.setattr(child_process.subprocess, "run", _refuse_to_start)
        assert vector_store.delete_session_documents(session_id) == 1
    assert _is_on_disk(store, _MARKER)

    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 0
    assert not _is_on_disk(store, _MARKER)


@pytest.mark.asyncio
async def test_retention_repeats_a_failed_end_of_an_ingest(store, monkeypatch) -> None:
    session_id = uuid4()
    with monkeypatch.context() as patch:
        patch.setattr(child_process.subprocess, "run", _refuse_to_start)
        _store(session_id, _MARKER)
    assert session_id in vector_store.unfinished_sessions()
    # Stands for the leftover memory, which is not there in every run.
    [vectors] = store.glob("*/length.bin")
    vectors.write_bytes(vectors.read_bytes()[:-4] + b"rest")

    await purge_expired_data(SessionStore(max_total_bytes=1))

    assert not vectors.read_bytes().endswith(b"rest")
    assert session_id not in vector_store.unfinished_sessions()


def test_sessions_of_an_earlier_process_are_checked_once(store, monkeypatch) -> None:
    session_id = uuid4()
    _store(session_id, _MARKER)

    monkeypatch.setattr(vector_store, "_earlier_sessions_listed", Event())
    assert session_id in vector_store.unfinished_sessions()
    vector_store.finish_ingest(session_id)
    assert session_id not in vector_store.unfinished_sessions()


def test_waiting_deletions_share_one_cleanup(store, monkeypatch) -> None:
    runs = []

    def count(task, *_args) -> bool:
        runs.append(task)
        sleep(0.2)
        return True

    monkeypatch.setattr(store_cleanup, "_run", count)
    (store / "chroma.sqlite3").touch()
    store_cleanup.mark_deleted_data()
    threads = [Thread(target=store_cleanup.erase_deleted_data, args=(store,)) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert runs == ["erase"]


def test_documents_can_be_stored_while_others_are_erased(store) -> None:
    errors: list[Exception] = []

    def store_and_delete() -> None:
        try:
            for _ in range(4):
                session_id = uuid4()
                _store(session_id, _MARKER)
                assert vector_store.delete_session_documents(session_id) == 1
        except Exception as exc:
            errors.append(exc)

    threads = [Thread(target=store_and_delete) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 0
    assert not _is_on_disk(store, _MARKER)


def _make_old(collection) -> None:
    # ChromaDB does not accept the index settings again.
    metadata = {k: v for k, v in collection.metadata.items() if not k.startswith("hnsw:")}
    collection.modify(metadata={**metadata, "created_at": 1})


def test_retention_looks_at_the_last_upload_of_a_session(store) -> None:
    session_id = uuid4()
    _store(session_id, "REGI", "a.pdf")
    client = create_persistent_chroma_client()
    [old] = client.list_collections()
    _make_old(old)
    _store(session_id, "UJ", "b.pdf")

    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 0

    for collection in client.list_collections():
        _make_old(collection)
    assert vector_store.delete_expired_documents(timedelta(hours=24), {session_id}) == 0
    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 2


def test_failed_storage_keeps_the_earlier_version(store, monkeypatch) -> None:
    session_id = uuid4()
    earlier = _store(session_id, "KORABBI")

    def failing_add(*_args) -> None:
        raise TypeError("tokenizer")

    monkeypatch.setattr(vector_store, "_add_chunks", failing_add)
    with pytest.raises(TypeError):
        _store(session_id, "UJABB")

    names = [collection.name for collection in create_persistent_chroma_client().list_collections()]
    assert names == [vector_store.document_collection_name(earlier)]
