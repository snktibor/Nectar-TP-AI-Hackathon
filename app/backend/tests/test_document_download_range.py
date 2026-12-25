"""Unit tests for byte-range document download responses."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi import HTTPException, status

from app.services.dataset_files import load_from_datasets
from app.services.file_response import build_file_response, parse_byte_range


def test_parse_byte_range_supports_open_ended_ranges() -> None:
    assert parse_byte_range("bytes=4-", 10) == (4, 9)


def test_parse_byte_range_supports_suffix_ranges() -> None:
    assert parse_byte_range("bytes=-4", 10) == (6, 9)


def test_build_file_response_returns_partial_content() -> None:
    response = build_file_response(
        payload=b"0123456789",
        filename="sample.pdf",
        media_type="application/pdf",
        range_header="bytes=2-5",
        cache_control="no-store",
    )

    assert response.status_code == status.HTTP_206_PARTIAL_CONTENT
    assert response.body == b"2345"
    assert response.headers["content-range"] == "bytes 2-5/10"
    assert response.headers["accept-ranges"] == "bytes"
    assert response.headers["content-length"] == "4"


def test_build_file_response_rejects_invalid_range() -> None:
    with pytest.raises(HTTPException) as exc_info:
        build_file_response(
            payload=b"0123456789",
            filename="sample.pdf",
            media_type="application/pdf",
            range_header="bytes=30-40",
            cache_control="no-store",
        )

    assert exc_info.value.status_code == status.HTTP_416_RANGE_NOT_SATISFIABLE
    assert exc_info.value.headers == {"Content-Range": "bytes */10"}


def test_build_file_response_encodes_non_latin1_filenames() -> None:
    response = build_file_response(
        payload=b"0123456789",
        filename="szerz\u0151d\u00e9s.pdf",
        media_type="application/pdf",
        range_header=None,
        cache_control="no-store",
    )

    assert response.headers["content-disposition"] == (
        'inline; filename="szerz_d_s.pdf"; filename*=UTF-8\'\'szerz%C5%91d%C3%A9s.pdf'
    )


def test_dataset_fallback_matches_filename_case_insensitively(
    tmp_path: Path,
) -> None:
    dataset_folder = tmp_path / "local"
    dataset_folder.mkdir()
    dataset_file = dataset_folder / "hig_local_file_2024_faulty.pdf"
    dataset_file.write_bytes(b"pdf-bytes")
    payload = load_from_datasets(tmp_path, "HIG_LocalFile_2024_FAULTY.pdf")

    assert payload == b"pdf-bytes"
