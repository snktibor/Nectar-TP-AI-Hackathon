"""The sample package covers the tax year 2024, to which the 45/2025 decree does not apply."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from app.core.settings import BACKEND_ROOT
from app.services.mock_agent_service import MockAgentService

_LATER_DECREE = re.compile(r"45\W*_?\W*2025|XII\.\s*23\.")
_VALID_DECREE = "32/2017. (X. 18.) NGM rendelet"


def _mock_report() -> str:
    report = MockAgentService._build_mock_report(uuid4(), uuid4(), datetime.now(UTC))
    # Without the ids, whose random digits could look like a decree.
    return "\n".join(
        finding.model_dump_json(exclude={"error_id", "risk_id", "element_id"})
        for finding in (
            *report.consistency_errors, *report.benchmark_risks, *report.missing_elements
        )
    )


def _file(path: str) -> str:
    return (BACKEND_ROOT / path).read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "text",
    [
        pytest.param(_mock_report(), id="mock audit"),
        pytest.param(_file("datasets/hig_annotations.json"), id="annotations"),
        pytest.param(_file("tests/fixtures/audit_report_sample.json"), id="sample report"),
    ],
)
def test_the_sample_names_the_decree_of_its_tax_year(text: str) -> None:
    assert _VALID_DECREE in text
    assert not _LATER_DECREE.search(text)
    # Its text is not in the repository, so no place in it can be cited.
    assert not re.search(re.escape(_VALID_DECREE) + r"\s*\d+(?:/[A-Z])?\.\s*§", text)
