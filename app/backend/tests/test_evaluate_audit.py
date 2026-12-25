"""The evaluator has to recognise the findings that the mock pipeline reports."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from app.services.mock_agent_service import MockAgentService
from scripts.evaluate_audit import DEFAULT_ANNOTATIONS, evaluate


def test_mock_report_matches_every_annotated_error(tmp_path: Path) -> None:
    report = MockAgentService._build_mock_report(uuid4(), uuid4(), datetime.now(UTC))
    audit_path = tmp_path / "audit.json"
    audit_path.write_text(
        json.dumps({"audit_status": "completed", "report": report.model_dump(mode="json")}),
        encoding="utf-8",
    )

    result = evaluate(audit_path, DEFAULT_ANNOTATIONS)

    assert result.metrics()["recall"] == 1.0
    assert result.false_positives == []
