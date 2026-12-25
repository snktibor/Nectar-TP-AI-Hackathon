"""FastAPI application entry point.

Wires routers, CORS, structured logging, rate limiting, and — most importantly —
installs exception handlers that force every error response through the standardized
envelope defined in `app.models.schemas.ApiResponse`.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1.endpoints import audits, documents, legal_sources, rag, reports
from app.core.http_security import (
    BodySizeLimitMiddleware,
    SecurityHeadersMiddleware,
    UnhandledErrorMiddleware,
)
from app.core.logging import configure_logging, rebind_external_loggers
from app.core.rate_limiter import limiter
from app.core.settings import get_settings
from app.models.schemas import ApiResponse, ErrorDetail, ResponseMeta
from app.services.rag_service import rag_service
from app.services.retention import run_retention_loop

logger = logging.getLogger(__name__)
configure_logging(get_settings())

_API_PREFIX = "/api/v1"
_UPLOAD_PATHS = frozenset({f"{_API_PREFIX}/documents/upload", f"{_API_PREFIX}/documents/ingest"})
_MAX_JSON_BODY_BYTES = 64 * 1024


# ---------------------------------------------------------------------------
# App factory
# ---------------------------------------------------------------------------


def _envelope_error(
    code: str,
    message: str,
    http_status: int,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    """Build a JSONResponse that conforms to the standardized envelope."""
    body = ApiResponse[None](
        success=False,
        data=None,
        error=ErrorDetail(code=code, message=message, details=details),
        meta=ResponseMeta(),
    )
    return JSONResponse(status_code=http_status, content=jsonable_encoder(body))


def _internal_error() -> JSONResponse:
    return _envelope_error(
        code="INTERNAL_SERVER_ERROR",
        message="An unexpected error occurred.",
        http_status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Re-bind uvicorn / httpx loggers AFTER uvicorn has applied its own log
    # config. configure_logging() at module import time truncated the file
    # and set propagate=True, but uvicorn injects its own handlers between
    # import and startup which can re-detach our file handler. Re-binding on
    # startup wins the race deterministically — does NOT truncate the file.
    rebind_external_loggers()
    logger.info(
        "FastAPI startup complete — log file is being written by AutoFlushFileHandler"
    )
    background_tasks = [
        asyncio.create_task(asyncio.to_thread(_warm_up_retrieval)),
        asyncio.create_task(run_retention_loop(documents.session_store)),
    ]
    yield
    for task in background_tasks:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def _warm_up_retrieval() -> None:
    """Load the embedding model early, so the first upload does not wait for it."""
    try:
        rag_service.warm_up()
    except Exception as exc:
        logger.warning("retrieval warm-up failed: error=%s", type(exc).__name__)


def _request_limit(path: str) -> int:
    return get_settings().max_request_bytes if path in _UPLOAD_PATHS else _MAX_JSON_BODY_BYTES


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="Transfer Pricing Audit AI — API",
        version="1.0.0",
        description=(
            "Asynchronous polling API for the multi-agent Transfer Pricing audit "
            "pipeline. All responses follow a standardized envelope: "
            "{success, data, error, meta}."
        ),
        lifespan=_lifespan,
    )

    # Middleware added later wraps the earlier ones, so security headers go last
    # and also cover CORS and error responses.
    app.add_middleware(UnhandledErrorMiddleware, error_response=_internal_error)
    app.add_middleware(BodySizeLimitMiddleware, limit_for_path=_request_limit)

    # CORS: explicit allowlist to avoid wildcard origin exposure.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allowed_origins),
        allow_origin_regex=settings.cors_allow_origin_regex,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Accept", "Content-Type", "Range"],
        expose_headers=["Accept-Ranges", "Content-Range", "Retry-After"],
    )
    app.add_middleware(SecurityHeadersMiddleware)

    app.state.limiter = limiter

    # ---- Routers -----------------------------------------------------------
    app.include_router(documents.router, prefix=_API_PREFIX)
    app.include_router(legal_sources.router, prefix=_API_PREFIX)
    app.include_router(audits.router, prefix=_API_PREFIX)
    app.include_router(rag.router, prefix=_API_PREFIX)
    app.include_router(reports.router, prefix=_API_PREFIX)

    # ---- Health probe ------------------------------------------------------
    @app.get("/health", tags=["system"])
    async def health() -> ApiResponse[dict[str, str]]:
        return ApiResponse[dict[str, str]](success=True, data={"status": "ok"})

    # ---- Exception handlers (envelope enforcement) -------------------------
    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        _request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        # Endpoints raise HTTPException with detail={"code", "message", "details"}.
        # Accept plain-string details too for safety.
        if isinstance(exc.detail, dict) and "code" in exc.detail and "message" in exc.detail:
            response = _envelope_error(
                code=str(exc.detail["code"]),
                message=str(exc.detail["message"]),
                http_status=exc.status_code,
                details=exc.detail.get("details"),
            )
        else:
            response = _envelope_error(
                code=f"HTTP_{exc.status_code}",
                message=str(exc.detail) if exc.detail else "HTTP error.",
                http_status=exc.status_code,
            )
        response.headers.update(exc.headers or {})
        return response

    @app.exception_handler(RateLimitExceeded)
    async def rate_limit_exception_handler(
        _request: Request, exc: RateLimitExceeded
    ) -> JSONResponse:
        response = _envelope_error(
            code="RATE_LIMITED",
            message="Too many requests. Please try again later.",
            http_status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
        if exc.limit is not None:
            response.headers["Retry-After"] = str(exc.limit.limit.get_expiry())
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return _envelope_error(
            code="VALIDATION_ERROR",
            message="Request payload failed validation.",
            http_status=status.HTTP_422_UNPROCESSABLE_CONTENT,
            # Location and reason only: the rejected input must not be echoed back.
            details={
                "errors": [
                    {"loc": list(error["loc"]), "msg": error["msg"], "type": error["type"]}
                    for error in exc.errors()
                ]
            },
        )

    return app


app = create_app()
