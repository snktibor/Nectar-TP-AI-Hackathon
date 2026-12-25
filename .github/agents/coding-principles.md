---
name: Coding Principles
description: SOLID, DRY, maintainability, and explainability guardrails for NECTAR TP.
tools: []
---
# Coding Principles (NECTAR TP)

## Design Priorities
1. Explainable outputs over opaque heuristics.
2. Deterministic classification for ruleset-driven steps.
3. Small, composable services.
4. Stable finding schema across agents.

## Required Practices
- Keep parsing, retrieval, agent logic, and scoring separated.
- Isolate external provider integrations behind adapters.
- Use clear naming aligned to transfer pricing domain.
- Prefer pure functions for scoring and categorization logic.

## Anti-Patterns To Avoid
- Monolithic orchestration functions.
- Duplicated severity logic in multiple layers.
- Findings without source references.
- Hidden fallback behavior that changes risk silently.

## Design System Exception Rules
- **No shadows (frontend):** Components use border and opacity for elevation. Do not add shadow classes.
- **Rate limiting (backend):** Protect upload (`5/minute`), ingest (`3/minute`), audit-start (`2/minute`), and retrieval (`60/minute`) endpoints against request flooding.
- **Session TTL (backend):** Session files and vectors expire 24 hours after the last upload; a background task purges them, and `DELETE /documents/{session_id}` removes them at once.
