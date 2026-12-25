"""ChromaDB vector storage and hybrid retrieval for document chunks.

Each uploaded document gets its own ChromaDB collection (``doc_{document_id}``)
so per-document agents can query a single document's RAG without contamination
from sibling files. Collection-level metadata records ``session_id``, the
detected ``doc_type`` and ``created_at``, so session-scoped queries and the
retention job can find the right collections without an external index.
"""

from __future__ import annotations

import logging
import re
import time
from collections import OrderedDict
from collections.abc import Sequence, Set
from contextlib import suppress
from dataclasses import dataclass, replace
from datetime import timedelta
from threading import Event, Lock
from typing import Any
from uuid import UUID

from chromadb import ClientAPI, Collection
from chromadb.errors import NotFoundError
from rank_bm25 import BM25Okapi

from app.core.settings import get_settings
from app.services.chroma_client import create_persistent_chroma_client, get_embedding_function
from app.services.chunker import TextChunk
from app.services.knowledge_graph import (
    deserialize_knowledge_triples,
    knowledge_entities,
    knowledge_graph,
    serialize_knowledge_triples,
)
from app.services.store_cleanup import (
    blank_unused_index_space,
    erase_deleted_data,
    mark_deleted_data,
)
from app.services.text_utils import strip_accents

logger = logging.getLogger(__name__)

_RRF_K = 60
_DENSE_WEIGHT = 0.5
_SPARSE_WEIGHT = 0.5
_STORE_BATCH_SIZE = 100

# Chroma writes a vector index to disk only after 1,000 entries by default. Until
# then it lives in a cache of about 100 indexes, and once it is evicted every
# vector query on that document fails. Two is the lowest value Chroma accepts.
_PERSIST_AFTER = 2
_MAX_CACHED_CORPORA = 64
_TOKEN_PATTERN = re.compile(r"\d+/\d+|[\w/-]{2,}", re.UNICODE)


@dataclass(frozen=True)
class _SearchHit:
    key: str
    text: str
    metadata: dict[str, Any]
    distance: float | None
    score: float
    retrieval_modes: tuple[str, ...]


@dataclass(frozen=True)
class _Corpus:
    """Full content of one collection together with its keyword index."""

    ids: list[str]
    documents: list[str]
    metadatas: list[dict[str, Any]]
    keyword_index: BM25Okapi | None


class _CorpusCache:
    """LRU cache of loaded corpora.

    A collection never changes after ingest, so its id plus its chunk count
    identifies the content. Building the keyword index is the expensive part of
    a hybrid query, and an audit asks many questions about the same documents.
    """

    def __init__(self, max_entries: int) -> None:
        self._entries: OrderedDict[tuple[str, int], _Corpus] = OrderedDict()
        self._max_entries = max_entries
        self._lock = Lock()

    def get(self, key: tuple[str, int]) -> _Corpus | None:
        with self._lock:
            corpus = self._entries.get(key)
            if corpus is not None:
                self._entries.move_to_end(key)
            return corpus

    def put(self, key: tuple[str, int], corpus: _Corpus) -> None:
        with self._lock:
            self._entries[key] = corpus
            self._entries.move_to_end(key)
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)

    def discard(self, collection_id: str) -> None:
        with self._lock:
            for key in [key for key in self._entries if key[0] == collection_id]:
                del self._entries[key]


_corpus_cache = _CorpusCache(_MAX_CACHED_CORPORA)

# Sessions whose index files may still hold leftover memory.
_unfinished_sessions: set[UUID] = set()
_earlier_sessions_listed = Event()


def document_collection_name(document_id: UUID) -> str:
    return f"doc_{str(document_id).replace('-', '_')}"


# ---------------------------------------------------------------------------
# Writing
# ---------------------------------------------------------------------------


def store_chunks(
    session_id: UUID,
    document_id: UUID,
    chunks: list[TextChunk],
    *,
    filename: str,
    doc_type: str,
) -> int:
    """Store the chunks of one document in its own collection.

    An earlier version of the same file in the session is replaced, otherwise
    an audit would read both versions. It stays when the new one cannot be stored.
    """
    _unfinished_sessions.add(session_id)
    client = create_persistent_chroma_client()
    previous_versions = [
        collection
        for collection in _session_collections(client, session_id)
        if collection.metadata.get("filename") == filename
    ]
    if chunks:
        collection = _create_document_collection(
            client, session_id, document_id, filename=filename, doc_type=doc_type
        )
        try:
            _add_chunks(collection, session_id, document_id, chunks)
        except Exception:
            _delete_collection(client, collection)
            raise
    for previous in previous_versions:
        _delete_collection(client, previous)

    for chunk in chunks:
        knowledge_graph.add_triples(
            session_id=session_id,
            document_id=document_id,
            chunk_id=chunk.chunk_id,
            triples=chunk.knowledge_triples,
        )
    logger.info(
        "stored chunks=%d document_id=%s session_id=%s", len(chunks), document_id, session_id
    )
    return len(chunks)


def _create_document_collection(
    client: ClientAPI, session_id: UUID, document_id: UUID, *, filename: str, doc_type: str
) -> Collection:
    return client.create_collection(
        name=document_collection_name(document_id),
        embedding_function=get_embedding_function(),  # type: ignore[arg-type]
        metadata={
            "hnsw:space": "cosine",
            "hnsw:batch_size": _PERSIST_AFTER,
            "hnsw:sync_threshold": _PERSIST_AFTER,
            "session_id": str(session_id),
            "document_id": str(document_id),
            "filename": filename,
            "doc_type": doc_type,
            "created_at": int(time.time()),
        },
    )


def _add_chunks(
    collection: Collection, session_id: UUID, document_id: UUID, chunks: list[TextChunk]
) -> None:
    for start in range(0, len(chunks), _STORE_BATCH_SIZE):
        batch = chunks[start : start + _STORE_BATCH_SIZE]
        rows: dict[str, Any] = {
            "ids": [chunk.chunk_id for chunk in batch],
            "documents": [chunk.text for chunk in batch],
            "metadatas": [
                {
                    "session_id": str(session_id),
                    "document_id": str(document_id),
                    "file_name": chunk.file_name,
                    "doc_type": chunk.doc_type,
                    "chapter_or_page": chunk.chapter_or_page,
                    "chunk_index": chunk.chunk_index,
                    "char_start": chunk.char_start,
                    "char_end": chunk.char_end,
                    "knowledge_triples": serialize_knowledge_triples(chunk.knowledge_triples),
                    "knowledge_entities": knowledge_entities(chunk.knowledge_triples),
                }
                for chunk in batch
            ],
        }
        collection.add(**rows)
        if len(batch) < _PERSIST_AFTER:  # Too few to reach the disk, so write them twice.
            collection.upsert(**rows)


def finish_ingest(session_id: UUID) -> None:
    """Clear leftover memory from the new index files. Call it after the last ``store_chunks``.

    A failure does not spoil the ingest: the retention run repeats the call. Nothing else
    may store documents of the session meanwhile.
    """
    try:
        collections = _session_collections(create_persistent_chroma_client(), session_id)
        done = blank_unused_index_space(
            get_settings().chroma_path, [item.id for item in collections]
        )
    except Exception as exc:
        logger.error("finishing an ingest failed: error=%s", type(exc).__name__)
        return
    if done:
        _unfinished_sessions.discard(session_id)


def unfinished_sessions() -> set[UUID]:
    """Sessions that still need ``finish_ingest``.

    The first call includes every stored session, because an earlier process may have
    stopped in the middle of an ingest.
    """
    if not _earlier_sessions_listed.is_set():
        for collection in create_persistent_chroma_client().list_collections():
            if session_id := (collection.metadata or {}).get("session_id"):
                _unfinished_sessions.add(UUID(session_id))
        _earlier_sessions_listed.set()
    return _unfinished_sessions.copy()


def _session_collections(client: ClientAPI, session_id: UUID) -> list[Collection]:
    return [
        collection
        for collection in client.list_collections()
        if (collection.metadata or {}).get("session_id") == str(session_id)
    ]


def delete_session_documents(session_id: UUID) -> int:
    """Delete every document collection of a session and return their number."""
    client = create_persistent_chroma_client()
    return _delete_and_erase(client, _session_collections(client, session_id))


def delete_expired_documents(max_age: timedelta, live_sessions: Set[UUID] = frozenset()) -> int:
    """Delete the documents of every session without an upload for ``max_age``.

    ``live_sessions`` are kept, because a file may be uploaded without being indexed.
    Collections without a creation time (indexed before retention existed) are left alone.
    """
    client = create_persistent_chroma_client()
    dated = [
        (collection, str(collection.metadata.get("session_id")), float(created_at))
        for collection in client.list_collections()
        if collection.metadata
        and isinstance(created_at := collection.metadata.get("created_at"), (int, float))
    ]
    last_upload = {str(session_id): time.time() for session_id in live_sessions}
    for _, session_id, created_at in dated:
        last_upload[session_id] = max(created_at, last_upload.get(session_id, 0.0))

    oldest_allowed = time.time() - max_age.total_seconds()
    return _delete_and_erase(
        client,
        [item for item, session_id, _ in dated if last_upload[session_id] < oldest_allowed],
    )


def _delete_and_erase(client: ClientAPI, collections: list[Collection]) -> int:
    for collection in collections:
        _delete_collection(client, collection)
    erase_deleted_data(get_settings().chroma_path)
    return len(collections)


def _delete_collection(client: ClientAPI, collection: Collection) -> None:
    # Another request may have deleted it already.
    with suppress(NotFoundError):
        client.delete_collection(name=collection.name)
        mark_deleted_data()
    _forget_collection(collection)


def _forget_collection(collection: Collection) -> None:
    """Drop everything held in memory for a collection."""
    _corpus_cache.discard(str(collection.id))
    metadata = collection.metadata or {}
    knowledge_graph.remove_document(
        str(metadata.get("session_id")), str(metadata.get("document_id"))
    )


# ---------------------------------------------------------------------------
# Hybrid retrieval
# ---------------------------------------------------------------------------


def query_collection_hybrid(
    collection: Any,
    query_text: str,
    n_results: int = 5,
    *,
    session_id: UUID | str | None = None,
) -> list[dict[str, Any]]:
    """Query one collection with dense vector + BM25 sparse fusion.

    Each result has ``text``, ``metadata``, ``distance`` and a normalized
    ``score``. When only one of the two searches finds anything, its ranking is
    used alone.
    """
    count = collection.count()
    if count == 0:
        return []

    corpus = _load_corpus(collection, count, session_id)
    expanded_query = knowledge_graph.expand_query(session_id=session_id, query=query_text)

    candidate_count = min(count, n_results * 4)
    dense_hits = _dense_hits(collection, expanded_query, candidate_count)
    sparse_hits = _sparse_hits(corpus, expanded_query, candidate_count)
    if dense_hits and sparse_hits:
        hits = _reciprocal_rank_fusion(dense_hits, sparse_hits, n_results)
    else:
        hits = (dense_hits or sparse_hits)[:n_results]

    extra_modes = ("graph_expanded",) if expanded_query != query_text else ()
    return [
        {
            "text": hit.text,
            "metadata": {
                **hit.metadata,
                "retrieval_modes": ",".join(sorted({*hit.retrieval_modes, *extra_modes})),
            },
            "distance": hit.distance,
            "score": round(hit.score, 6),
        }
        for hit in hits
    ]


def _load_corpus(collection: Any, count: int, session_id: UUID | str | None) -> _Corpus:
    collection_id = getattr(collection, "id", None)
    key = (str(collection_id), count)
    cached = _corpus_cache.get(key) if collection_id else None
    if cached is not None:
        return cached

    content = collection.get(include=["documents", "metadatas"])
    documents = [str(document) for document in content["documents"] or []]
    metadatas = [dict(metadata or {}) for metadata in content["metadatas"] or []]
    tokenized = [_tokenize(document) for document in documents]
    corpus = _Corpus(
        ids=list(content["ids"]),
        documents=documents,
        metadatas=metadatas,
        keyword_index=BM25Okapi(tokenized) if any(tokenized) else None,
    )
    if session_id is not None:
        _add_corpus_to_graph(corpus, session_id)
    if collection_id:
        _corpus_cache.put(key, corpus)
        try:
            collection.count()
        except NotFoundError:  # Deleted while it was loading, so its text must not stay.
            _forget_collection(collection)
            raise
    return corpus


def _add_corpus_to_graph(corpus: _Corpus, session_id: UUID | str) -> None:
    """Load the relationships stored with the chunks into the in-memory graph."""
    for chunk_id, metadata in zip(corpus.ids, corpus.metadatas, strict=True):
        if metadata.get("document_id"):
            knowledge_graph.add_triples(
                session_id=session_id,
                document_id=metadata["document_id"],
                chunk_id=chunk_id,
                triples=deserialize_knowledge_triples(metadata.get("knowledge_triples")),
            )


def _dense_hits(collection: Any, query_text: str, n_results: int) -> list[_SearchHit]:
    try:
        results = collection.query(query_texts=[query_text], n_results=n_results)
    except Exception as exc:
        logger.warning("dense vector query skipped: error=%s", type(exc).__name__)
        return []
    return [
        _SearchHit(
            key=chunk_id,
            text=document,
            metadata=dict(metadata or {}),
            distance=distance,
            score=max(0.0, min(1.0, 1.0 - float(distance))),
            retrieval_modes=("dense",),
        )
        for chunk_id, document, metadata, distance in zip(
            results["ids"][0],
            results["documents"][0],
            results["metadatas"][0],
            results["distances"][0],
            strict=True,
        )
    ]


def _sparse_hits(corpus: _Corpus, query_text: str, n_results: int) -> list[_SearchHit]:
    query_tokens = _tokenize(query_text)
    if corpus.keyword_index is None or not query_tokens:
        return []

    scores: Sequence[float] = corpus.keyword_index.get_scores(query_tokens)
    ranked = sorted(range(len(scores)), key=lambda index: float(scores[index]), reverse=True)
    max_score = float(scores[ranked[0]])
    hits: list[_SearchHit] = []
    for index in ranked[:n_results]:
        raw_score = float(scores[index])
        if raw_score <= 0.0:
            break
        normalized_score = raw_score / max_score
        hits.append(
            _SearchHit(
                key=corpus.ids[index],
                text=corpus.documents[index],
                metadata=corpus.metadatas[index],
                distance=1.0 - normalized_score,
                score=normalized_score,
                retrieval_modes=("bm25",),
            )
        )
    return hits


def _reciprocal_rank_fusion(
    dense_hits: list[_SearchHit],
    sparse_hits: list[_SearchHit],
    n_results: int,
) -> list[_SearchHit]:
    pooled: dict[str, _SearchHit] = {}
    scores: dict[str, float] = {}
    modes: dict[str, set[str]] = {}
    for hits, weight in ((dense_hits, _DENSE_WEIGHT), (sparse_hits, _SPARSE_WEIGHT)):
        for rank, hit in enumerate(hits, start=1):
            pooled.setdefault(hit.key, hit)
            scores[hit.key] = scores.get(hit.key, 0.0) + weight / (_RRF_K + rank)
            modes.setdefault(hit.key, set()).update(hit.retrieval_modes)

    max_score = max(scores.values())
    ranked = sorted(scores, key=lambda key: scores[key], reverse=True)[:n_results]
    return [
        replace(
            pooled[key],
            score=scores[key] / max_score,
            distance=1.0 - scores[key] / max_score,
            retrieval_modes=tuple(sorted(modes[key])),
        )
        for key in ranked
    ]


def _tokenize(value: str) -> list[str]:
    return _TOKEN_PATTERN.findall(strip_accents(value))
