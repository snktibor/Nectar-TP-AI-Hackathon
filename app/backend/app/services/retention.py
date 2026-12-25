"""Periodic removal of confidential session data after its lifetime."""

from __future__ import annotations

import asyncio
import logging

from app.services.agent_orchestrator import purge_expired_audits
from app.services.session_store import SESSION_TTL, SessionStore
from app.services.vector_store import (
    delete_expired_documents,
    finish_ingest,
    unfinished_sessions,
)

logger = logging.getLogger(__name__)

_INTERVAL_SECONDS = 15 * 60


async def run_retention_loop(session_store: SessionStore) -> None:
    """Purge expired data at startup and then at a fixed interval, until cancelled."""
    while True:
        await purge_expired_data(session_store)
        await asyncio.sleep(_INTERVAL_SECONDS)


async def purge_expired_data(session_store: SessionStore) -> None:
    """Remove expired files and reports from memory and expired vectors from ChromaDB.

    Report files in ``NECTAR_AUDIT_REPORT_DIR`` are the operator's archive and stay.
    """
    sessions = session_store.purge_expired()
    audits = purge_expired_audits(SESSION_TTL)
    try:
        collections = await asyncio.to_thread(
            delete_expired_documents, SESSION_TTL, session_store.live_session_ids()
        )
        for session_id in await asyncio.to_thread(unfinished_sessions):
            async with session_store.session_lock(session_id):
                await asyncio.to_thread(finish_ingest, session_id)
    except Exception as exc:
        logger.error("vector retention failed: error=%s", type(exc).__name__)
        return
    if sessions or audits or collections:
        logger.info(
            "expired data removed sessions=%d audits=%d collections=%d",
            sessions,
            audits,
            collections,
        )
