"""Settings + redaction filter unit tests."""

from __future__ import annotations

import logging

import pytest
from pydantic import ValidationError

from app.core.logging import configure_logging, crash_report
from app.core.settings import Settings, get_settings


def test_settings_loads_from_env(monkeypatch) -> None:
    monkeypatch.setenv("NECTAR_ANTHROPIC_API_KEY", "key-xyz")
    monkeypatch.setenv("NECTAR_AGENT_TIMEOUT_S", "12.5")
    monkeypatch.setenv("NECTAR_USE_REAL_AGENTS", "false")

    get_settings.cache_clear()
    s = get_settings()

    assert s.anthropic_api_key is not None
    assert s.anthropic_api_key.get_secret_value() == "key-xyz"
    assert s.agent_timeout_s == pytest.approx(12.5)
    assert s.use_real_agents is False
    assert s.model_doc_agent.startswith("claude-")


def test_settings_accepts_anthropic_api_key_alias(monkeypatch) -> None:
    monkeypatch.delenv("NECTAR_ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "alias-key")

    get_settings.cache_clear()
    s = get_settings()

    assert s.anthropic_api_key is not None
    assert s.anthropic_api_key.get_secret_value() == "alias-key"


def test_settings_optional_key_does_not_crash(monkeypatch) -> None:
    """Missing key must not crash imports — only call-time errors are acceptable.

    Construct Settings directly with `_env_file=None` so the developer's local
    `.env` (which legitimately contains an API key) cannot leak into this test.
    """
    monkeypatch.delenv("NECTAR_ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.anthropic_api_key is None


def test_settings_treats_blank_anthropic_key_as_missing(monkeypatch) -> None:
    monkeypatch.setenv("NECTAR_ANTHROPIC_API_KEY", "   ")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    get_settings.cache_clear()
    s = get_settings()

    assert s.anthropic_api_key is None
    assert s.has_anthropic_credentials is False


def test_settings_defaults_to_mock_agents_without_env(monkeypatch) -> None:
    monkeypatch.delenv("NECTAR_USE_REAL_AGENTS", raising=False)
    monkeypatch.delenv("NECTAR_ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)

    s = Settings(_env_file=None)  # type: ignore[call-arg]

    assert s.use_real_agents is False
    assert s.has_anthropic_credentials is False
    assert s.chroma_anonymized_telemetry is False


def test_settings_default_output_paths_use_logs_folder(monkeypatch) -> None:
    monkeypatch.delenv("NECTAR_LOG_FILE_PATH")
    monkeypatch.delenv("NECTAR_AUDIT_REPORT_DIR")

    s = Settings(_env_file=None)  # type: ignore[call-arg]

    assert s.log_file_path is not None
    assert s.audit_report_dir is not None
    assert s.log_file_path.parts[-2:] == ("logs", "logs.txt")
    assert s.audit_report_dir.parts[-2:] == ("logs", "audit_reports")


def test_redacting_filter_masks_known_keys(caplog) -> None:
    settings = Settings(anthropic_api_key=None)  # type: ignore[arg-type]
    configure_logging(settings)

    logger = logging.getLogger("nectar.test_redact")
    with caplog.at_level(logging.INFO, logger="nectar.test_redact"):
        logger.info("evt", extra={"text": "TOP-SECRET-DOC", "agent_id": "master_file_agent"})

    record = caplog.records[-1]
    masked = getattr(record, "text", None)
    assert masked == "<redacted:14 chars>", masked
    assert getattr(record, "agent_id", None) == "master_file_agent"  # not redacted


def test_dict_arguments_are_redacted(caplog) -> None:
    configure_logging(get_settings())

    with caplog.at_level(logging.INFO):
        logging.getLogger("x").info("%(text)s %(agent_id)s", {"text": "hello", "agent_id": "a"})

    assert caplog.records[-1].getMessage() == "<redacted:5 chars> a"


def test_empty_paths_disable_file_output(monkeypatch) -> None:
    monkeypatch.setenv("NECTAR_LOG_FILE_PATH", "")
    monkeypatch.setenv("NECTAR_AUDIT_REPORT_DIR", "")

    settings = Settings()

    assert settings.log_file_path is None
    assert settings.audit_report_dir is None


def test_crash_report_leaves_the_message_out() -> None:
    text = "confidential"
    try:
        raise ValueError(text)
    except ValueError as exc:
        report = crash_report(exc)

    assert report.startswith("ValueError\n")
    assert "test_crash_report" in report
    assert text not in report


@pytest.mark.parametrize("value", ["https://a.hu, https://b.hu", '["https://a.hu", "https://b.hu"]'])
def test_cors_origins_accept_a_plain_and_a_json_list(monkeypatch, value: str) -> None:
    monkeypatch.setenv("NECTAR_CORS_ALLOWED_ORIGINS", value)

    assert Settings().cors_allowed_origins == ("https://a.hu", "https://b.hu")


@pytest.mark.parametrize("value", ["*", "https://a.hu,*", '["*"]'])
def test_cors_wildcard_is_refused(monkeypatch, value: str) -> None:
    monkeypatch.setenv("NECTAR_CORS_ALLOWED_ORIGINS", value)

    with pytest.raises(ValidationError):
        Settings()


@pytest.mark.parametrize(
    "value",
    [".*", "^https?://.+$", "http://.*", r"https?://.*:\d+", r"https?://.*\.com", "["],
)
def test_too_wide_or_invalid_cors_pattern_is_refused(monkeypatch, value: str) -> None:
    monkeypatch.setenv("NECTAR_CORS_ALLOW_ORIGIN_REGEX", value)

    with pytest.raises(ValidationError):
        Settings()


def test_access_log_hides_search_texts(settings, caplog) -> None:
    configure_logging(settings)
    access_log = logging.getLogger("uvicorn.access")
    with caplog.at_level(logging.INFO):
        access_log.info(
            '%s - "%s %s HTTP/%s" %d', "127.0.0.1", "GET", "/rag/x?q=TITKOS", "1.1", 200
        )
        logging.getLogger("httpx").info("GET https://ec.europa.eu/vat/HU12345678")

    assert '"GET /rag/x HTTP/1.1" 200' in caplog.text
    assert "TITKOS" not in caplog.text
    assert "HU12345678" not in caplog.text
