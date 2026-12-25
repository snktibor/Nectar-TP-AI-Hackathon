"""Regression test: hydrating the knowledge graph from stored chunk metadata."""

from __future__ import annotations

from uuid import uuid4

from app.services import vector_store
from app.services.knowledge_graph import KnowledgeTriple, serialize_knowledge_triples


def test_stored_triples_can_be_loaded_back_into_the_graph() -> None:
    context = vector_store._GraphHydrationContext(
        session_id=uuid4(),
        document_id=uuid4(),
        file_name="master.pdf",
        doc_type="master_file",
    )
    triples = (KnowledgeTriple("Alpha Kft", "owned_by", "Beta Holding"),)
    metadata = {"chunk_index": 2, "knowledge_triples": serialize_knowledge_triples(triples)}

    # One chunk with a stored id and one that needs the fallback id.
    vector_store._add_metadata_triples_to_graph(context, [metadata, metadata], ["chunk-a"])
