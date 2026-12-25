"""Vector store tests: graph hydration, replacement, deletion and corpus caching."""

from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from chromadb.errors import NotFoundError

from app.services import vector_store
from app.services.chroma_client import (
    create_ephemeral_chroma_client,
    create_persistent_chroma_client,
)
from app.services.chunker import chunk_document
from app.services.knowledge_graph import (
    KnowledgeTriple,
    knowledge_graph,
    serialize_knowledge_triples,
)


class _LengthEmbedding:
    """Tiny deterministic stand-in for the sentence-transformer model."""

    def __call__(self, input: list[str]) -> list[list[float]]:
        return [[float(len(text) % 7 + 1), float(len(text) % 5 + 1), 1.0] for text in input]

    def embed_query(self, input: list[str]) -> list[list[float]]:
        return self(input)

    @staticmethod
    def name() -> str:
        return "default"

    def is_legacy(self) -> bool:
        return True

    def default_space(self) -> str:
        return "cosine"

    def supported_spaces(self) -> list[str]:
        return ["cosine"]


@pytest.fixture
def client(monkeypatch):
    chroma = create_ephemeral_chroma_client()
    monkeypatch.setattr(vector_store, "create_persistent_chroma_client", lambda: chroma)
    monkeypatch.setattr(vector_store, "get_embedding_function", _LengthEmbedding)
    yield chroma
    for collection in chroma.list_collections():
        chroma.delete_collection(collection.name)


def _store(session_id, text: str, filename: str = "contract.pdf"):
    document_id = uuid4()
    chunks = chunk_document([(1, text)], filename, "contract")
    vector_store.store_chunks(
        session_id, document_id, chunks, filename=filename, doc_type="contract"
    )
    return document_id


def test_stored_triples_can_be_loaded_back_into_the_graph() -> None:
    session_id = uuid4()
    triples = (KnowledgeTriple("Alpha Kft", "owned_by", "Beta Holding"),)
    corpus = vector_store._Corpus(
        ids=["chunk-a", "chunk-b"],
        documents=["a", "b"],
        metadatas=[
            {
                "document_id": str(uuid4()),
                "knowledge_triples": serialize_knowledge_triples(triples),
            },
            {},  # A chunk stored without relationships must not break the others.
        ],
        keyword_index=None,
    )

    vector_store._add_corpus_to_graph(corpus, session_id)

    assert knowledge_graph.related_entities(session_id=session_id, query="Alpha Kft") == (
        "Beta Holding",
    )


def test_reingesting_a_file_replaces_the_earlier_version(client) -> None:
    session_id = uuid4()
    _store(session_id, "royalty is five percent")
    _store(uuid4(), "another session keeps its own copy")
    second = _store(session_id, "royalty is seven percent")

    in_session = [
        collection
        for collection in client.list_collections()
        if collection.metadata["session_id"] == str(session_id)
    ]
    assert [collection.name for collection in in_session] == [
        vector_store.document_collection_name(second)
    ]
    assert len(client.list_collections()) == 2


def test_delete_session_documents_only_touches_that_session(client) -> None:
    session_id = uuid4()
    _store(session_id, "one", "a.pdf")
    _store(session_id, "two", "b.pdf")
    other = _store(uuid4(), "three")

    assert vector_store.delete_session_documents(session_id) == 2
    assert vector_store.delete_session_documents(session_id) == 0
    assert [c.name for c in client.list_collections()] == [
        vector_store.document_collection_name(other)
    ]


def test_retention_deletes_expired_documents_but_not_the_legal_corpus(client) -> None:
    client.create_collection("legal_knowledge", embedding_function=_LengthEmbedding())
    _store(uuid4(), "expired")

    assert vector_store.delete_expired_documents(timedelta(hours=24)) == 0
    assert vector_store.delete_expired_documents(timedelta(seconds=-60)) == 1
    assert [c.name for c in client.list_collections()] == ["legal_knowledge"]


def test_keyword_index_is_built_once_per_collection(client, monkeypatch) -> None:
    document_id = _store(uuid4(), "royalty payment for know-how")
    collection = client.get_collection(
        vector_store.document_collection_name(document_id),
        embedding_function=_LengthEmbedding(),
    )
    builds = 0
    original = vector_store.BM25Okapi

    def counting_index(tokens: list[list[str]]):
        nonlocal builds
        builds += 1
        return original(tokens)

    monkeypatch.setattr(vector_store, "BM25Okapi", counting_index)

    first = vector_store.query_collection_hybrid(collection, "royalty")
    second = vector_store.query_collection_hybrid(collection, "royalty")

    assert builds == 1
    assert first == second


def test_text_of_a_collection_deleted_while_loading_is_not_kept(client) -> None:
    session_id = uuid4()
    document_id = _store(session_id, "Alpha Kft owned by Beta Holding")
    collection = client.get_collection(
        vector_store.document_collection_name(document_id), embedding_function=_LengthEmbedding()
    )

    class DeletedWhileLoading:
        id = collection.id
        metadata = collection.metadata
        count = staticmethod(collection.count)

        @staticmethod
        def get(**kwargs):
            content = collection.get(**kwargs)
            vector_store.delete_session_documents(session_id)
            return content

    with pytest.raises(NotFoundError):
        vector_store._load_corpus(DeletedWhileLoading(), 1, session_id)

    assert vector_store._corpus_cache.get((str(collection.id), 1)) is None


def test_deleting_twice_is_harmless(client) -> None:
    document_id = _store(uuid4(), "one")
    collection = client.get_collection(
        vector_store.document_collection_name(document_id), embedding_function=_LengthEmbedding()
    )

    vector_store._delete_collection(client, collection)
    vector_store._delete_collection(client, collection)


def test_vector_search_survives_eviction_from_memory(monkeypatch, tmp_path) -> None:
    """Chroma keeps about 100 used indexes in memory. The others must be on disk."""
    chroma = create_persistent_chroma_client(tmp_path)
    monkeypatch.setattr(vector_store, "create_persistent_chroma_client", lambda: chroma)
    monkeypatch.setattr(vector_store, "get_embedding_function", _LengthEmbedding)
    texts = ("one short chunk", "\n\n".join("royalty " * 90 for _ in range(3)))
    collections = [
        chroma.get_collection(
            vector_store.document_collection_name(_store(uuid4(), texts[index % 2])),
            embedding_function=_LengthEmbedding(),
        )
        for index in range(120)
    ]

    for _ in range(2):
        for index, collection in enumerate(collections):
            assert vector_store._dense_hits(collection, "query", 1), f"document {index}"
