"""No-op Chroma telemetry implementation for confidential local processing."""

from __future__ import annotations

from typing import override

from chromadb.config import System
from chromadb.telemetry.product import ProductTelemetryClient, ProductTelemetryEvent


class NoopProductTelemetry(ProductTelemetryClient):
    """Drop Chroma product telemetry events without network calls or log noise."""

    def __init__(self, system: System) -> None:
        super().__init__(system)

    @override
    def capture(self, event: ProductTelemetryEvent) -> None:
        return None
