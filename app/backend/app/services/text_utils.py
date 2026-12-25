"""Text normalization shared by classification, retrieval and the knowledge graph."""

from __future__ import annotations

import unicodedata


def normalize_text(value: str) -> str:
    """Case-fold, strip accents and collapse whitespace."""
    return " ".join(strip_accents(value).split())


def strip_accents(value: str) -> str:
    """Case-fold and drop combining marks, keeping the original whitespace."""
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))
