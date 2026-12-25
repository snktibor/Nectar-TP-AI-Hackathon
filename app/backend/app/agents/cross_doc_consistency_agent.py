"""Cross-document consistency specialist.

Unlike the per-document agents, this one queries every per-document RAG in
the session AND the legal knowledge collection in a single fan-out, so it
can detect contradictions BETWEEN documents and between a document and the
cited law.

The dispatcher in `base.py` is reused; only the retrieval step is overridden, so
the RAG call does not filter by `doc_type`.
"""

from __future__ import annotations

from pathlib import Path
from typing import ClassVar, Protocol, runtime_checkable
from uuid import UUID

from app.agents.base import DocumentTypeAgent
from app.models.schemas import DocumentType, EvidenceChunk

_CROSS_DOC_N_RESULTS = 8


@runtime_checkable
class CrossDocRagService(Protocol):
    """Expanded RAG contract: cross-doc fan-out + legal knowledge merge."""

    async def query_cross_doc_context(
        self,
        session_id: UUID,
        query: str,
        n_results: int = 8,
    ) -> list[EvidenceChunk]: ...


class CrossDocConsistencyAgent(DocumentTypeAgent):
    """Compares claims across the entire session corpus + legal RAG."""

    agent_id: ClassVar[str] = "cross_doc_consistency_agent"
    doc_type: ClassVar[DocumentType] = DocumentType.CROSS_DOCUMENT
    prompt_path: ClassVar[Path] = (
        Path(__file__).parent / "prompts" / "cross_doc_consistency_v1.md"
    )
    prompt_version: ClassVar[str] = "cross_doc_consistency_v1"

    def initial_user_message(self, session_id: UUID) -> str:
        return (
            f"You are reviewing the full transfer-pricing package uploaded in "
            f"session {session_id}. Your goal is cross-document consistency: "
            "compare entity roles, transaction values, declared TP methods, "
            "intangible ownership, dates, and policy statements across the "
            "Master File, Local File, contracts, invoices, and benchmark study, "
            "and weigh them against the legal corpus (32/2017 NGM, OECD TPG, "
            "HU Act LXXXI). Issue several search_context queries — one per "
            "topic — before recording findings. Every consistency_error must "
            "cite at least two evidence chunks from different sources."
        )

    @property
    def _default_n_results(self) -> int:
        return _CROSS_DOC_N_RESULTS

    async def _retrieve(
        self, session_id: UUID, query: str, n_results: int
    ) -> list[EvidenceChunk]:
        if not isinstance(self._rag, CrossDocRagService):
            raise TypeError("The configured RAG service has no cross-document retrieval.")
        return await self._rag.query_cross_doc_context(
            session_id=session_id, query=query, n_results=n_results
        )
