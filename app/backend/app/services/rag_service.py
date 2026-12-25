"""RAG service — vector retrieval over legal knowledge and per-document RAGs.

ChromaDB collections:
- ``legal_knowledge``: static index of rulesets/ PDFs (laws, OECD guidelines).
  Built once with ``scripts/index_rulesets.py``, in a store of its own.
- ``doc_{document_id}``: one collection per uploaded document, written by
  ``vector_store.store_chunks``. Each per-document agent queries exactly one
  of these; the cross-document consistency agent fans out across all
  collections that share the same ``session_id`` in their metadata.

All collections share paraphrase-multilingual-MiniLM-L12-v2 so similarity
scores remain comparable across legal and uploaded-document queries.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from enum import Enum
from functools import cached_property
from typing import Any, ClassVar
from uuid import UUID

import numpy as np
from chromadb import ClientAPI, Collection
from chromadb.errors import NotFoundError

from app.core.settings import get_settings
from app.models.schemas import DocumentType, EvidenceChunk
from app.services.chroma_client import (
    CachingEmbeddingFunction,
    create_persistent_chroma_client,
    get_embedding_function,
)
from app.services.text_utils import normalize_text
from app.services.vector_store import document_collection_name, query_collection_hybrid

logger = logging.getLogger("nectar.rag")

LEGAL_COLLECTION = "legal_knowledge"
_EVIDENCE_QUOTE_LENGTH = 250


@dataclass(frozen=True)
class RagChunk:
    """A single retrieved text chunk with full provenance.

    `char_start` / `char_end` are pulled from ChromaDB metadata when present
    (the ingest pipeline writes them). They let the UI
    highlight the precise span when the user clicks a finding.
    `source_kind` distinguishes legal-corpus chunks from uploaded-document
    chunks so the frontend routes the click-through to the right viewer.
    """

    text: str
    source: str
    page: int
    chunk_index: int
    score: float
    char_start: int | None = None
    char_end: int | None = None
    source_kind: str = "document"
    source_id: str | None = None
    source_title: str | None = None
    source_url: str | None = None
    source_version: str | None = None
    section_id: str | None = None
    citation_label: str | None = None
    agent_scopes: tuple[str, ...] = ()
    priority_topics: tuple[str, ...] = ()


    def to_evidence(self) -> EvidenceChunk:
        """Convert to the citation DTO shared with agents and the frontend."""
        return EvidenceChunk(
            filename=self.source,
            page=self.page,
            chunk_index=self.chunk_index,
            quote=self.text[:_EVIDENCE_QUOTE_LENGTH] or None,
            char_start=self.char_start,
            char_end=self.char_end,
            source_kind="legal" if self.source_kind == "legal" else "document",
            source_id=self.source_id,
            source_title=self.source_title,
            source_url=self.source_url,
            source_version=self.source_version,
            section_id=self.section_id,
            citation_label=self.citation_label,
        )


class RetrievalIntent(str, Enum):
    """Semantic route categories for advanced RAG queries."""

    LEGAL_SPECIFIC = "legal_specific"
    TRANSACTION_SPECIFIC = "transaction_specific"
    MACRO_LEVEL = "macro_level"
    DEFAULT = "default"


@dataclass(frozen=True)
class RetrievalRoute:
    """Collection routing decision made before retrieval."""

    intent: RetrievalIntent
    doc_types: tuple[DocumentType, ...]
    include_legal: bool


class SemanticRouter:
    """Cheap query router using keywords plus optional embedding similarity."""

    _ROUTE_DESCRIPTIONS: ClassVar[dict[RetrievalIntent, str]] = {
        RetrievalIntent.LEGAL_SPECIFIC: (
            "legal statute decree regulation NGM NAV OECD law citation section penalty"
        ),
        RetrievalIntent.TRANSACTION_SPECIFIC: (
            "invoice contract payment price amount buyer seller service royalty markup transaction"
        ),
        RetrievalIntent.MACRO_LEVEL: (
            "master file group structure ownership supply chain intangibles global policy parent"
        ),
    }
    _KEYWORDS: ClassVar[dict[RetrievalIntent, tuple[str, ...]]] = {
        RetrievalIntent.LEGAL_SPECIFIC: (
            "32/2017",
            "ngm",
            "oecd",
            "nav",
            "decree",
            "law",
            "regulation",
            "penalty",
            "documentation obligation",
            "rendelet",
            "jogszabaly",
            "birsag",
        ),
        RetrievalIntent.TRANSACTION_SPECIFIC: (
            "invoice",
            "contract",
            "agreement",
            "payment",
            "price",
            "amount",
            "royalty",
            "markup",
            "iqr",
            "benchmark",
            "szamla",
            "szerzodes",
            "fizetes",
        ),
        RetrievalIntent.MACRO_LEVEL: (
            "master file",
            "group",
            "ownership",
            "parent",
            "subsidiary",
            "supply chain",
            "intangibles",
            "global",
            "anyavallalat",
            "vallalatcsoport",
        ),
    }

    def __init__(
        self, embedding_function: Callable[[list[str]], Sequence[Any]] | None = None
    ) -> None:
        self._embedding_function = embedding_function

    def route(self, query: str, requested_doc_type: DocumentType | None = None) -> RetrievalRoute:
        keyword_scores = self._keyword_scores(query)
        scores = dict(keyword_scores)
        embedding_scores = self._embedding_scores(query)
        for intent, score in embedding_scores.items():
            scores[intent] = scores.get(intent, 0.0) + score

        best_intent = max(scores, key=lambda intent: scores[intent])
        if scores[best_intent] <= 0.0:
            route = self._default_route(requested_doc_type)
        else:
            route = self._intent_route(best_intent, requested_doc_type)
        _log_route_decision(route, requested_doc_type, keyword_scores, embedding_scores)
        return route

    def _keyword_scores(self, query: str) -> dict[RetrievalIntent, float]:
        normalized_query = normalize_text(query)
        scores: dict[RetrievalIntent, float] = {
            RetrievalIntent.LEGAL_SPECIFIC: 0.0,
            RetrievalIntent.TRANSACTION_SPECIFIC: 0.0,
            RetrievalIntent.MACRO_LEVEL: 0.0,
        }
        for intent, keywords in self._KEYWORDS.items():
            hits = sum(1 for keyword in keywords if normalize_text(keyword) in normalized_query)
            scores[intent] = min(1.0, hits / 3.0)
        return scores

    def _embedding_scores(self, query: str) -> dict[RetrievalIntent, float]:
        if self._embedding_function is None:
            return {}
        try:
            query_vector = self._embedding_function([query])[0]
            return {
                intent: 0.35
                * max(
                    0.0,
                    _cosine_similarity(query_vector, self._embedding_function([description])[0]),
                )
                for intent, description in self._ROUTE_DESCRIPTIONS.items()
            }
        except Exception as exc:
            logger.debug("semantic router embedding fallback: error=%s", type(exc).__name__)
            return {}

    def _default_route(self, requested_doc_type: DocumentType | None) -> RetrievalRoute:
        doc_types: tuple[DocumentType, ...] = ()
        if requested_doc_type and requested_doc_type != DocumentType.CROSS_DOCUMENT:
            doc_types = (requested_doc_type,)
        return RetrievalRoute(
            intent=RetrievalIntent.DEFAULT,
            doc_types=doc_types,
            include_legal=True,
        )

    def _intent_route(
        self,
        intent: RetrievalIntent,
        requested_doc_type: DocumentType | None,
    ) -> RetrievalRoute:
        requested_scope = _requested_doc_types(requested_doc_type)
        if intent == RetrievalIntent.LEGAL_SPECIFIC:
            return RetrievalRoute(intent=intent, doc_types=(), include_legal=True)
        if requested_scope:
            return RetrievalRoute(intent=intent, doc_types=requested_scope, include_legal=True)
        if intent == RetrievalIntent.TRANSACTION_SPECIFIC:
            return RetrievalRoute(
                intent=intent,
                doc_types=(DocumentType.CONTRACT, DocumentType.INVOICE),
                include_legal=False,
            )
        if intent == RetrievalIntent.MACRO_LEVEL:
            return RetrievalRoute(
                intent=intent,
                doc_types=(DocumentType.MASTER_FILE,),
                include_legal=False,
            )
        return self._default_route(requested_doc_type)


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


class RagService:
    """Thin wrapper around ChromaDB providing query operations for agents.

    The database client and the embedding model load on first use, so importing
    this module stays cheap.
    """

    @cached_property
    def _client(self) -> ClientAPI:
        return create_persistent_chroma_client()

    @cached_property
    def _legal_client(self) -> ClientAPI:
        return create_persistent_chroma_client(get_settings().legal_chroma_path)

    @cached_property
    def _embed(self) -> CachingEmbeddingFunction:
        return get_embedding_function()

    @cached_property
    def _router(self) -> SemanticRouter:
        return SemanticRouter(embedding_function=self._embed.embed_query)

    def warm_up(self) -> None:
        """Load everything a first query needs."""
        self._router.route("transfer pricing")
        self.query_legal_knowledge("transfer pricing", n_results=1)

    # -- Query -----------------------------------------------------------------

    def query_legal_knowledge(
        self,
        query: str,
        n_results: int = 5,
        *,
        agent_scope: str | None = None,
        source_ids: set[str] | None = None,
    ) -> list[RagChunk]:
        """Retrieve the most relevant chunks from the static legal knowledge base."""
        try:
            collection = self._legal_client.get_collection(
                LEGAL_COLLECTION,
                embedding_function=self._embed,  # type: ignore[arg-type]
            )
            results = query_collection_hybrid(collection, query, n_results=n_results * 4)
            chunks = self._parse_serialized_results(results, source_kind="legal")
            if source_ids:
                chunks = [chunk for chunk in chunks if chunk.source_id in source_ids]
            return _rerank_legal_chunks(
                chunks,
                query=query,
                agent_scope=agent_scope,
                source_ids=source_ids or set(),
            )[:n_results]
        except NotFoundError:
            logger.warning("legal index is missing, run: python -m scripts.index_rulesets")
            return []
        except Exception as exc:
            logger.warning("legal rag query skipped: error=%s", type(exc).__name__)
            return []

    def query_document(self, document_id: UUID, query: str, n_results: int = 5) -> list[RagChunk]:
        """Retrieve chunks from a single uploaded document's RAG."""
        return self._query_collection(document_collection_name(document_id), query, n_results)

    def query_session_documents(
        self,
        session_id: UUID,
        query: str,
        n_results_per_doc: int = 3,
        doc_types: tuple[DocumentType, ...] | None = None,
    ) -> list[RagChunk]:
        """Fan-out query across the per-document RAGs of a session, best first.

        ``doc_types`` narrows the search. ``None`` means every document.
        """
        wanted_types = None if doc_types is None else {doc_type.value for doc_type in doc_types}
        merged: list[RagChunk] = []
        for collection in self._session_collections(session_id):
            if wanted_types is None or (collection.metadata or {}).get("doc_type") in wanted_types:
                merged.extend(self._query_collection(collection.name, query, n_results_per_doc))
        merged.sort(key=lambda chunk: -chunk.score)
        return merged

    # -- Agent-facing combined query -------------------------------------------

    async def query_context(
        self,
        session_id: UUID,
        doc_type: DocumentType,
        query: str,
        n_results: int = 5,
    ) -> list[EvidenceChunk]:
        """Combined retrieval: per-doc RAG (filtered by doc_type) + legal knowledge.

        Called by every specialist agent in ``base.py``. ChromaDB is sync so we
        run both queries in a thread pool and merge the results before returning.
        """
        route = await asyncio.to_thread(self._router.route, query, doc_type)
        legal_share = max(1, n_results // 3)
        doc_limit = max(1, n_results - legal_share) if route.include_legal else n_results
        legal_limit = legal_share if route.doc_types else n_results

        doc_chunks, legal_chunks = await asyncio.gather(
            asyncio.to_thread(
                self.query_session_documents, session_id, query, doc_limit, route.doc_types
            ),
            asyncio.to_thread(
                self.query_legal_knowledge, query, legal_limit, agent_scope=doc_type.value
            )
            if route.include_legal
            else _no_chunks(),
        )
        merged = doc_chunks[:doc_limit] + legal_chunks
        if not merged and route.intent != RetrievalIntent.DEFAULT:
            # The router guessed a scope without any content: use the requested one.
            doc_chunks, legal_chunks = await asyncio.gather(
                asyncio.to_thread(
                    self.query_session_documents, session_id, query, n_results, (doc_type,)
                ),
                asyncio.to_thread(
                    self.query_legal_knowledge,
                    query,
                    max(2, n_results // 2),
                    agent_scope=doc_type.value,
                ),
            )
            merged = doc_chunks + legal_chunks
        return _best_evidence(merged, n_results)

    async def query_cross_doc_context(
        self,
        session_id: UUID,
        query: str,
        n_results: int = 8,
    ) -> list[EvidenceChunk]:
        """Cross-document retrieval for the consistency agent.

        Fans out across EVERY per-document collection in the session (no
        doc_type filter) and merges with the static legal knowledge base.
        Used by the cross-document consistency agent so it can spot
        contradictions between e.g. Master File claims and Local File facts,
        with the relevant legal context attached.
        """
        route = await asyncio.to_thread(self._router.route, query, DocumentType.CROSS_DOCUMENT)
        is_legal = route.intent == RetrievalIntent.LEGAL_SPECIFIC
        doc_chunks, legal_chunks = await asyncio.gather(
            asyncio.to_thread(
                self.query_session_documents, session_id, query, max(2, n_results // 2)
            ),
            asyncio.to_thread(
                self.query_legal_knowledge,
                query,
                n_results if is_legal else max(2, n_results // 3),
                agent_scope=DocumentType.CROSS_DOCUMENT.value,
            ),
        )
        return _best_evidence(doc_chunks + legal_chunks, n_results)

    def list_session_documents(self, session_id: UUID) -> list[dict[str, Any]]:
        """Enumerate the per-document collections registered for ``session_id``."""
        return [
            {
                "document_id": (collection.metadata or {}).get("document_id"),
                "filename": (collection.metadata or {}).get("filename"),
                "doc_type": (collection.metadata or {}).get("doc_type"),
                "collection": collection.name,
                "chunk_count": collection.count(),
            }
            for collection in self._session_collections(session_id)
        ]

    # -- Internal --------------------------------------------------------------

    def _session_collections(self, session_id: UUID) -> list[Collection]:
        return [
            collection
            for collection in self._client.list_collections()
            if (collection.metadata or {}).get("session_id") == str(session_id)
        ]

    def _query_collection(self, name: str, query: str, n_results: int) -> list[RagChunk]:
        """Query one document collection, or return nothing if it is unusable.

        ChromaDB can list a collection whose HNSW segment is missing on disk
        (typical after an interrupted ingest). Losing one broken collection is
        far better than crashing the whole agent.
        """
        try:
            collection = self._client.get_collection(
                name, embedding_function=self._embed  # type: ignore[arg-type]
            )
            results = query_collection_hybrid(
                collection,
                query,
                n_results=n_results,
                session_id=(collection.metadata or {}).get("session_id"),
            )
            return self._parse_serialized_results(results)
        except Exception as exc:
            logger.warning(
                "document rag query skipped: collection=%s error=%s", name, type(exc).__name__
            )
            return []

    @staticmethod
    def _parse_serialized_results(
        results: list[dict[str, Any]], *, source_kind: str = "document"
    ) -> list[RagChunk]:
        parsed: list[RagChunk] = []
        for entry in results:
            meta = _entry_metadata(entry)
            char_start, char_end = _metadata_offsets(meta)

            parsed.append(
                RagChunk(
                    text=str(entry.get("text") or ""),
                    source=_metadata_source(meta),
                    page=_metadata_page(meta),
                    chunk_index=_metadata_chunk_index(meta),
                    score=_entry_score(entry),
                    char_start=char_start,
                    char_end=char_end,
                    source_kind=source_kind,
                    source_id=_metadata_text(meta.get("source_id")),
                    source_title=_metadata_text(meta.get("source_title")),
                    source_url=_metadata_text(
                        meta.get("source_url")
                        or meta.get("official_url")
                        or meta.get("download_url")
                    ),
                    source_version=_metadata_text(meta.get("source_version")),
                    section_id=_metadata_text(meta.get("section_id")),
                    citation_label=_metadata_text(meta.get("citation_label")),
                    agent_scopes=_metadata_tuple(meta.get("agent_scopes")),
                    priority_topics=_metadata_tuple(meta.get("priority_topics")),
                )
            )
        return parsed


async def _no_chunks() -> list[RagChunk]:
    return []


def _best_evidence(chunks: list[RagChunk], n_results: int) -> list[EvidenceChunk]:
    ranked = sorted(chunks, key=lambda chunk: -chunk.score)
    return [chunk.to_evidence() for chunk in ranked[:n_results]]


def _requested_doc_types(doc_type: DocumentType | None) -> tuple[DocumentType, ...]:
    doc_types: list[DocumentType] = []
    if doc_type is not None and doc_type != DocumentType.CROSS_DOCUMENT:
        doc_types.append(doc_type)
    return tuple(doc_types)


def _log_route_decision(
    route: RetrievalRoute,
    requested_doc_type: DocumentType | None,
    keyword_scores: dict[RetrievalIntent, float],
    embedding_scores: dict[RetrievalIntent, float],
) -> None:
    logger.info(
        "rag semantic route intent=%s requested_doc_type=%s doc_types=%s include_legal=%s "
        "keyword_scores=%s embedding_scores=%s",
        route.intent.value,
        requested_doc_type.value if requested_doc_type else None,
        [doc_type.value for doc_type in route.doc_types],
        route.include_legal,
        {intent.value: round(score, 4) for intent, score in keyword_scores.items()},
        {intent.value: round(score, 4) for intent, score in embedding_scores.items()},
    )


def _rerank_legal_chunks(
    chunks: list[RagChunk],
    *,
    query: str,
    agent_scope: str | None,
    source_ids: set[str],
) -> list[RagChunk]:
    """Apply deterministic legal-source boosts after vector retrieval."""
    normalized_query = normalize_text(query)
    ranked: list[RagChunk] = []
    for chunk in chunks:
        boosted_score = chunk.score
        if agent_scope and (
            agent_scope in chunk.agent_scopes or "all" in chunk.agent_scopes
        ):
            boosted_score += 0.07
        if source_ids and chunk.source_id in source_ids:
            boosted_score += 0.06
        topic_hits = sum(
            1
            for topic in chunk.priority_topics
            if topic and normalize_text(topic) in normalized_query
        )
        boosted_score += min(0.06, topic_hits * 0.015)
        ranked.append(replace(chunk, score=round(min(boosted_score, 1.0), 4)))

    ranked.sort(key=lambda chunk: chunk.score, reverse=True)
    return ranked


def _metadata_text(value: Any) -> str | None:
    """Return non-empty metadata values as strings."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _metadata_tuple(value: Any) -> tuple[str, ...]:
    text = _metadata_text(value)
    if text is None:
        return ()
    return tuple(part.strip() for part in text.split(",") if part.strip())


def _entry_metadata(entry: dict[str, Any]) -> dict[str, Any]:
    meta_raw = entry.get("metadata") or {}
    return meta_raw if isinstance(meta_raw, dict) else {}


def _metadata_page(meta: dict[str, Any]) -> int:
    page_raw = str(meta.get("chapter_or_page") or meta.get("page") or "0")
    return int("".join(ch for ch in page_raw if ch.isdigit()) or 0)


def _metadata_offsets(meta: dict[str, Any]) -> tuple[int | None, int | None]:
    char_start_raw = meta.get("char_start")
    char_end_raw = meta.get("char_end")
    char_start = int(char_start_raw) if isinstance(char_start_raw, (int, float)) else None
    char_end = int(char_end_raw) if isinstance(char_end_raw, (int, float)) else None
    return char_start, char_end


def _metadata_source(meta: dict[str, Any]) -> str:
    return str(meta.get("file_name") or meta.get("source") or meta.get("filename") or "")


def _metadata_chunk_index(meta: dict[str, Any]) -> int:
    raw = meta.get("chunk_index", 0)
    return int(raw) if isinstance(raw, (int, float, str)) and str(raw).isdigit() else 0


def _entry_score(entry: dict[str, Any]) -> float:
    score_raw = entry.get("score")
    distance_raw = entry.get("distance")
    if isinstance(score_raw, (int, float)):
        return round(max(0.0, min(1.0, float(score_raw))), 4)
    if isinstance(distance_raw, (int, float)):
        return round(max(0.0, min(1.0, 1.0 - float(distance_raw))), 4)
    return 0.0


def _cosine_similarity(left: Sequence[float], right: Sequence[float]) -> float:
    a, b = np.asarray(left, dtype=float), np.asarray(right, dtype=float)
    norms = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(a @ b) / norms if norms > 1e-12 else 0.0


rag_service = RagService()
