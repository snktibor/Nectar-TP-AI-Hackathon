"""Periodic removal of confidential session data after its lifetime."""

from __future__ import annotations

import asyncio
import logging

from app.services.session_store import SESSION_TTL, SessionStore
from app.services.vector_store import delete_expired_documents

logger = logging.getLogger(__name__)

_INTERVAL_SECONDS = 15 * 60


async def run_retention_loop(session_store: SessionStore) -> None:
    """Purge expired data at startup and then at a fixed interval, until cancelled."""
    while True:
        await purge_expired_data(session_store)
        await asyncio.sleep(_INTERVAL_SECONDS)


async def purge_expired_data(session_store: SessionStore) -> None:
    """Remove expired files from memory and expired vectors from ChromaDB."""
    sessions = session_store.purge_expired()
    try:
        collections = await asyncio.to_thread(delete_expired_documents, SESSION_TTL)
    except Exception as exc:
        logger.error("vector retention failed: error=%s", type(exc).__name__)
        return
    if sessions or collections:
        logger.info("expired data removed sessions=%d collections=%d", sessions, collections)
