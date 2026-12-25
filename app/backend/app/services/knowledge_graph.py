"""Lightweight Knowledge Graph support for the RAG pipeline.

ChromaDB remains the durable store through serialized triples in chunk metadata.
NetworkX provides a cheap runtime expansion layer for entity relationships.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from threading import RLock
from typing import Protocol
from uuid import UUID

import networkx as nx

from app.services.text_utils import normalize_text

# Starts at a word and limits its length. Otherwise long text without spaces takes
# minutes, because the search starts again at every letter or hyphen. A hyphen after
# a space is a list item.
_NAME_WORD = r"[A-Z][A-Za-z0-9&,'()/-]{0,60}"
_ENTITY_PATTERN = rf"(?-i:(?:(?<![A-Za-z0-9&,'/-])|(?<=\s-)){_NAME_WORD}(?:\s+{_NAME_WORD}){{0,7}})"
_MAX_TRIPLES_PER_CHUNK = 8
_MAX_ENTITY_LENGTH = 96
_TOKEN_PATTERN = re.compile(r"\d+/\d+|[\w/-]{3,}", re.UNICODE)


@dataclass(frozen=True)
class KnowledgeTriple:
    """One subject-predicate-object relationship extracted from a chunk."""

    subject: str
    predicate: str
    object_label: str

    def as_metadata(self) -> dict[str, str]:
        return {
            "subject": self.subject,
            "predicate": self.predicate,
            "object": self.object_label,
        }


class KnowledgeTripleExtractor(Protocol):
    """Extraction strategy used by the chunker."""

    def extract(self, text: str, doc_type: str) -> tuple[KnowledgeTriple, ...]: ...


class RuleBasedKnowledgeTripleExtractor:
    """Offline-safe triple extractor used as the local default.

    A production LLM-backed extractor can be swapped in behind the same protocol
    later. The PoC default keeps ingest token-free when real-agent credentials
    are absent.
    """

    def __init__(self) -> None:
        self._patterns: tuple[tuple[re.Pattern[str], str], ...] = (
            (
                re.compile(
                    rf"(?P<subject>{_ENTITY_PATTERN})\s+"
                    rf"(?:is\s+owned\s+by|owned\s+by|belongs\s+to)\s+"
                    rf"(?P<object>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "owned_by",
            ),
            (
                re.compile(
                    rf"(?P<object>{_ENTITY_PATTERN})\s+(?:owns|owner\s+of)\s+"
                    rf"(?P<subject>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "owned_by",
            ),
            (
                re.compile(
                    rf"(?P<subject>{_ENTITY_PATTERN})\s+"
                    rf"(?:provides\s+services\s+to|supplies|manufactures\s+for|sells\s+to)\s+"
                    rf"(?P<object>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "provides_to",
            ),
            (
                re.compile(
                    rf"(?P<subject>{_ENTITY_PATTERN})\s+"
                    rf"(?:pays|paid|invoices|charges)\s+(?P<object>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "transacts_with",
            ),
            (
                re.compile(
                    rf"(?P<subject>{_ENTITY_PATTERN})\s+"
                    rf"(?:tulajdonosa|tulajdonaban\s+all|leanyvallalata)\s+"
                    rf"(?P<object>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "owned_by",
            ),
            (
                re.compile(
                    rf"(?P<subject>{_ENTITY_PATTERN})\s+"
                    rf"(?:fizet|szamlaz|szolgaltatast\s+nyujt)\s+"
                    rf"(?P<object>{_ENTITY_PATTERN})",
                    re.IGNORECASE,
                ),
                "transacts_with",
            ),
        )

    def extract(self, text: str, doc_type: str) -> tuple[KnowledgeTriple, ...]:
        triples: list[KnowledgeTriple] = []
        seen: set[tuple[str, str, str]] = set()

        for pattern, predicate in self._patterns:
            for match in pattern.finditer(text):
                subject = _clean_entity(match.group("subject"))
                object_label = _clean_entity(match.group("object"))
                if not _is_valid_entity(subject) or not _is_valid_entity(object_label):
                    continue
                key = (subject.casefold(), predicate, object_label.casefold())
                if key in seen:
                    continue
                triples.append(
                    KnowledgeTriple(
                        subject=subject,
                        predicate=_doc_type_predicate(predicate, doc_type),
                        object_label=object_label,
                    )
                )
                seen.add(key)
                if len(triples) >= _MAX_TRIPLES_PER_CHUNK:
                    return tuple(triples)

        return tuple(triples)


class LightweightKnowledgeGraph:
    """Entity graph per session, used to expand RAG queries by related entities.

    Ingest and retrieval run in worker threads, so access is serialized.
    """

    def __init__(self) -> None:
        self._sessions: dict[str, nx.MultiDiGraph] = {}
        self._lock = RLock()

    def add_triples(
        self,
        *,
        session_id: UUID | str,
        document_id: UUID | str,
        chunk_id: str,
        triples: tuple[KnowledgeTriple, ...],
    ) -> None:
        """Add the triples of one chunk. Adding the same chunk twice is a no-op."""
        if not triples:
            return

        with self._lock:
            graph = self._sessions.setdefault(str(session_id), nx.MultiDiGraph())
            indexed_chunks: set[str] = graph.graph.setdefault("chunks", set())
            if chunk_id in indexed_chunks:
                return
            indexed_chunks.add(chunk_id)
            for triple in triples:
                subject_key = normalize_text(triple.subject)
                object_key = normalize_text(triple.object_label)
                graph.add_node(subject_key, label=triple.subject)
                graph.add_node(object_key, label=triple.object_label)
                graph.add_edge(
                    subject_key,
                    object_key,
                    predicate=triple.predicate,
                    document_id=str(document_id),
                    chunk_id=chunk_id,
                )

    def remove_document(self, session_id: UUID | str, document_id: UUID | str) -> None:
        """Forget every relationship that came from one document."""
        with self._lock:
            graph = self._sessions.get(str(session_id))
            if graph is None:
                return
            removed = [
                (source, target, key, data["chunk_id"])
                for source, target, key, data in graph.edges(keys=True, data=True)
                if data["document_id"] == str(document_id)
            ]
            for source, target, key, chunk_id in removed:
                graph.remove_edge(source, target, key)
                graph.graph["chunks"].discard(chunk_id)
            graph.remove_nodes_from([node for node, degree in graph.degree() if degree == 0])
            if graph.number_of_nodes() == 0:
                del self._sessions[str(session_id)]

    def related_entities(
        self,
        *,
        session_id: UUID | str,
        query: str,
        limit: int = 8,
    ) -> tuple[str, ...]:
        """Return labels of the entities linked to the ones named in the query."""
        with self._lock:
            graph = self._sessions.get(str(session_id))
            if graph is None:
                return ()

            query_norm = normalize_text(query)
            query_tokens = set(_TOKEN_PATTERN.findall(query_norm))
            labels: dict[str, str] = {}
            for node in graph:
                if node not in query_norm and query_tokens.isdisjoint(_TOKEN_PATTERN.findall(node)):
                    continue
                for related_node in (*graph.successors(node), *graph.predecessors(node)):
                    label = str(graph.nodes[related_node]["label"])
                    labels.setdefault(label.casefold(), label)
                    if len(labels) >= limit:
                        return tuple(labels.values())
            return tuple(labels.values())

    def expand_query(self, *, session_id: UUID | str | None, query: str, limit: int = 6) -> str:
        if session_id is None:
            return query
        related = self.related_entities(session_id=session_id, query=query, limit=limit)
        if not related:
            return query
        return f"{query} related entities: {' '.join(related)}"[:1000]


def serialize_knowledge_triples(triples: tuple[KnowledgeTriple, ...]) -> str:
    if not triples:
        return "[]"
    return json.dumps(
        [triple.as_metadata() for triple in triples],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def deserialize_knowledge_triples(value: object) -> tuple[KnowledgeTriple, ...]:
    if not isinstance(value, str) or not value.strip():
        return ()
    try:
        raw_items = json.loads(value)
    except json.JSONDecodeError:
        return ()
    if not isinstance(raw_items, list):
        return ()

    triples: list[KnowledgeTriple] = []
    for item in raw_items[:_MAX_TRIPLES_PER_CHUNK]:
        if not isinstance(item, dict):
            continue
        subject = _clean_entity(str(item.get("subject") or ""))
        predicate = str(item.get("predicate") or "related_to").strip() or "related_to"
        object_label = _clean_entity(str(item.get("object") or ""))
        if _is_valid_entity(subject) and _is_valid_entity(object_label):
            triples.append(KnowledgeTriple(subject, predicate, object_label))
    return tuple(triples)


def knowledge_entities(triples: tuple[KnowledgeTriple, ...]) -> str:
    values: list[str] = []
    seen: set[str] = set()
    for triple in triples:
        for entity in (triple.subject, triple.object_label):
            key = entity.casefold()
            if key not in seen:
                values.append(entity)
                seen.add(key)
    return ",".join(values)


def _clean_entity(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip(" .,:;\n\t")[:_MAX_ENTITY_LENGTH]


def _is_valid_entity(value: str) -> bool:
    if len(value) < 2 or len(value) > _MAX_ENTITY_LENGTH:
        return False
    return any(char.isalpha() for char in value)


def _doc_type_predicate(predicate: str, doc_type: str) -> str:
    if doc_type in {"invoice", "contract"} and predicate == "transacts_with":
        return "transaction_counterparty"
    return predicate


knowledge_graph = LightweightKnowledgeGraph()
