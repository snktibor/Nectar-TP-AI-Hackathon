"""Tests for pinned official legal source catalog handling."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError
from pypdf import PdfReader

from app.core.settings import get_settings
from app.models.schemas import EvidenceChunk
from app.services import rag_service
from app.services.chroma_client import create_persistent_chroma_client
from app.services.legal_source_catalog import (
    load_legal_source_catalog,
    source_section_for_page,
    source_to_chroma_metadata,
    validate_source_files,
)
from app.services.rag_service import RagService
from tests.test_store_cleanup import _ConstantEmbedding


def test_catalog_loads_index_enabled_sources_and_hashes_match() -> None:
    catalog = load_legal_source_catalog()

    source_ids = {source.source_id for source in catalog.iter_indexable_sources()}
    assert source_ids == {
        "HU_TAO_ACT_1996_LXXXI",
        "HU_NGM_DECREE_45_2025",
        "HU_NAV_TP_DATA_SERVICE_GUIDE_2024",
        "HU_NAV_INFO_BOOKLET_41_TAO_2026",
        "HU_MAGYAR_KOZLONY_2025_157",
        "OECD_TPG_2010_HU",
        "OECD_TPG_2022",
    }

    statuses = validate_source_files(catalog)
    assert all(status.ok for status in statuses)


def test_catalog_rejects_paths_outside_rulesets(tmp_path) -> None:
    payload = {
        "catalog_version": "test",
        "sources": [
            {
                "source_id": "BAD_SOURCE",
                "title": "Bad source",
                "source_type": "law",
                "jurisdiction": "HU",
                "language": "hu",
                "local_path": "../secret.pdf",
                "index_enabled": True,
                "update_mode": "manual_cache",
                "access_status": "cached",
                "citation_label": "Bad",
            }
        ],
    }
    catalog_path = tmp_path / "official_sources.json"
    catalog_path.write_text(json.dumps(payload), encoding="utf-8")

    with pytest.raises(ValidationError):
        load_legal_source_catalog(catalog_path)


def test_source_metadata_round_trips_through_rag_parser() -> None:
    catalog = load_legal_source_catalog()
    source = catalog.get_source("OECD_TPG_2022")
    assert source is not None

    metadata = source_to_chroma_metadata(
        source,
        catalog_version=catalog.catalog_version,
    )
    assert "benchmark_study" in str(metadata["agent_scopes"])
    assert "comparability analysis" in str(metadata["priority_topics"])
    metadata.update(
        {
            "source": "oecd_tpg_2022_en.pdf",
            "page": "page_160",
            "chunk_index": 12,
            "char_start": 120,
            "char_end": 240,
            "section_id": "OECD_TPG_2022.Ch_V",
        }
    )
    results = [
        {"text": "Chapter V documentation text", "metadata": metadata, "distance": 0.25}
    ]

    chunk = RagService._parse_serialized_results(results, source_kind="legal")[0]

    assert chunk.source_id == "OECD_TPG_2022"
    assert chunk.source_title == source.title
    assert chunk.source_url == source.official_url
    assert chunk.source_version == "2022"
    assert chunk.citation_label == "OECD TPG 2022"
    assert chunk.section_id == "OECD_TPG_2022.Ch_V"
    assert "benchmark_study" in chunk.agent_scopes
    assert "comparability analysis" in chunk.priority_topics
    assert chunk.page == 160
    assert chunk.score == pytest.approx(0.75)

    evidence = EvidenceChunk(
        filename=chunk.source,
        page=chunk.page,
        chunk_index=chunk.chunk_index,
        quote=chunk.text,
        char_start=chunk.char_start,
        char_end=chunk.char_end,
        source_kind="legal",
        source_id=chunk.source_id,
        source_title=chunk.source_title,
        source_url=chunk.source_url,
        source_version=chunk.source_version,
        citation_label=chunk.citation_label,
    )
    assert evidence.source_id == "OECD_TPG_2022"


def test_the_legal_corpus_has_a_store_of_its_own(monkeypatch, tmp_path) -> None:
    monkeypatch.setattr(get_settings(), "chroma_path", tmp_path)
    monkeypatch.setattr(rag_service, "get_embedding_function", _ConstantEmbedding)
    service = RagService()
    assert service.query_legal_knowledge("szokásos piaci ár") == []

    client = create_persistent_chroma_client(tmp_path / "legal")
    client.create_collection(
        rag_service.LEGAL_COLLECTION, embedding_function=_ConstantEmbedding()
    ).add(ids=["1"], documents=["A szokásos piaci ár"], metadatas=[{"source": "tao.pdf"}])

    assert [c.text for c in service.query_legal_knowledge("szokásos piaci ár")] == [
        "A szokásos piaci ár"
    ]


def test_page_hints_point_at_the_section_in_the_pdf() -> None:
    headings = {
        "HU_Act_LXXXI_1996.18": "18. §",
        "HU_Act_LXXXI_1996.19": "19. §",
        "45_2025_NGM.section_1": "1. §",
        "45_2025_NGM.section_4": "4. §",
        "45_2025_NGM.section_6": "6. §",
        "45_2025_NGM.section_8": "8. §",
        "NAV_INFO_BOOKLET_41_TAO_2026.arm_length": "5.13. Kapcsolt",
        "NAV_INFO_BOOKLET_41_TAO_2026.adjustment": "adóalap-korrekciót",
        "NAV_INFO_BOOKLET_41_TAO_2026.tax_rate": "10. Az adó mértéke",
        "HU_MAGYAR_KOZLONY_2025_157.ngm_45_header": "45/2025. (XII. 23.) NGM",
        "HU_MAGYAR_KOZLONY_2025_157.tp_scope": "A rendelet hatálya",
        "OECD_TPG_2010_HU.CH_I": "I. fejezet",
        "OECD_TPG_2010_HU.CH_II": "II. fejezet",
        "OECD_TPG_2010_HU.CH_V": "V. fejezet",
        "OECD_TPG_2022.Ch_I": "Chapter I ",
        "OECD_TPG_2022.Ch_II": "Chapter II ",
        "OECD_TPG_2022.Ch_III": "Chapter III ",
        "OECD_TPG_2022.Ch_V": "Chapter V ",
        "OECD_TPG_2022.Ch_VI": "Chapter VI ",
        "OECD_TPG_2022.Ch_VII": "Chapter VII ",
    }
    checked = {}
    catalog = load_legal_source_catalog()
    for source in catalog.sources:
        sections = [section for section in source.sections if section.page_hint is not None]
        if sections:
            pages = PdfReader(catalog.resolve_local_path(source)).pages
        for section in sections:
            text = " ".join(pages[section.page_hint].extract_text().split(" "))
            checked[section.section_id] = headings[section.section_id] in text

            assert source_section_for_page(source, section.page_hint + 1) is not None

    assert checked == dict.fromkeys(headings, True)


@pytest.mark.parametrize(
    ("source_id", "page", "section_id"),
    [
        ("HU_TAO_ACT_1996_LXXXI", 74, "HU_Act_LXXXI_1996.18"),
        ("HU_TAO_ACT_1996_LXXXI", 100, None),
        ("HU_MAGYAR_KOZLONY_2025_157", 143, "HU_MAGYAR_KOZLONY_2025_157.tp_scope"),
        ("HU_MAGYAR_KOZLONY_2025_157", 161, None),
        ("OECD_TPG_2022", 174, "OECD_TPG_2022.Ch_III"),
        ("OECD_TPG_2022", 175, None),
        ("OECD_TPG_2022", 500, None),
    ],
)
def test_pages_outside_the_listed_sections_have_none(
    source_id: str, page: int, section_id: str | None
) -> None:
    sources = {source.source_id: source for source in load_legal_source_catalog().sources}

    section = source_section_for_page(sources[source_id], page)

    assert (section and section.section_id) == section_id
