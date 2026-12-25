"""External tax-number / VAT verification service.

EU counterparties → live VIES REST API (no auth required).
HU counterparties → NAV mock (no technical user key available for the hackathon).
"""

from __future__ import annotations

import logging
import re

import httpx

logger = logging.getLogger("nectar.services.tax_api")

_VIES_BASE = "https://ec.europa.eu/taxation_customs/vies/rest-api/ms/{cc}/vat/{vat}"
_TIMEOUT = 10.0
_COUNTRY_CODE_PATTERN = re.compile(r"[A-Z]{2}")
_VAT_NUMBER_PATTERN = re.compile(r"[A-Z0-9+*]{2,14}")


async def verify_tax_number(country_code: str, vat_number: str) -> dict[str, object]:
    """Return a validation result dict for the given tax / VAT number.

    Keys: is_valid (bool), company_name (str), company_address (str), source (str).

    An ``error`` key is added when the number could not be checked at all.
    """
    cc = country_code.upper().strip()
    vat = re.sub(r"[\s.-]", "", vat_number).upper()

    # Both values end up in the registry URL and originate from document text,
    # so anything but the plain registry formats is refused (SSRF, path injection).
    if not _COUNTRY_CODE_PATTERN.fullmatch(cc):
        return _error_result("TAX_API", "Invalid country code format.")
    if not _VAT_NUMBER_PATTERN.fullmatch(vat):
        return _error_result("TAX_API", "Invalid VAT number format.")

    if cc == "HU":
        return _mock_nav(vat)

    return await _query_vies(cc, vat)


# ---------------------------------------------------------------------------
# Hungarian NAV — mock (no technical user key for hackathon)
# ---------------------------------------------------------------------------


def _mock_nav(vat_number: str) -> dict[str, object]:
    invalid = vat_number.startswith("999")
    return {
        "is_valid": not invalid,
        "company_name": "" if invalid else "Hungarian Entity (mock)",
        "company_address": "" if invalid else "Hungary (mock)",
        "source": "NAV_API_MOCK",
    }


# ---------------------------------------------------------------------------
# EU VIES REST API — live
# ---------------------------------------------------------------------------


async def _query_vies(country_code: str, vat_number: str) -> dict[str, object]:
    url = _VIES_BASE.format(cc=country_code, vat=vat_number)
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            response = await client.get(url)
            response.raise_for_status()
            data = response.json()
    except httpx.HTTPStatusError as exc:
        logger.warning(
            "VIES HTTP error status=%d country=%s", exc.response.status_code, country_code
        )
        return _error_result("EU_VIES_API_LIVE", "The registry rejected the lookup.")
    except (httpx.RequestError, ValueError) as exc:
        logger.warning("VIES lookup failed error=%s country=%s", type(exc).__name__, country_code)
        return _error_result("EU_VIES_API_LIVE", "The registry could not be reached.")

    is_valid: bool = bool(data.get("isValid", False))
    company_name: str = data.get("name") or ""
    company_address: str = data.get("address") or ""

    return {
        "is_valid": is_valid,
        "company_name": company_name,
        "company_address": company_address,
        "source": "EU_VIES_API_LIVE",
    }


def _error_result(source: str, reason: str) -> dict[str, object]:
    return {
        "is_valid": False,
        "company_name": "",
        "company_address": "",
        "source": source,
        "error": reason,
    }
