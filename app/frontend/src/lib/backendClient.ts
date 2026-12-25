import { ApiError, apiRequest, toApiUrl } from './api'
import type {
  BackendAuditReport,
  BackendAuditStartResponse,
  BackendAuditStatusResponse,
  BackendEnterpriseReportPayload,
} from './backendAudit'
import type { IngestResponse, SessionDeleteResponse } from '../types/api'

const AUDIT_REQUEST_TIMEOUT_MS = 30_000

export function documentFileUrl(sessionId: string, filename: string): string {
  return toApiUrl(
    `/api/v1/documents/${encodeURIComponent(sessionId)}/file/${encodeURIComponent(filename)}`,
  )
}

export function legalSourceFileUrl(sourceId: string): string {
  return toApiUrl(`/api/v1/legal-sources/${encodeURIComponent(sourceId)}/file`)
}

/** Results come back in the order of `files`. */
export function ingestDocuments(
  sessionId: string,
  files: readonly File[],
): Promise<IngestResponse> {
  const formData = new FormData()
  formData.append('session_id', sessionId)
  for (const file of files) {
    formData.append('files', file)
  }

  return apiRequest<IngestResponse>('/api/v1/documents/ingest', {
    method: 'POST',
    body: formData,
    fallbackMessage: 'A dokumentumok beolvasása sikertelen volt.',
  })
}

/**
 * Removes the files and vectors of a session that is no longer shown.
 * Fire and forget: the server also drops old sessions, so a failure must not stop the user.
 */
export function discardDocumentSession(sessionId: string): void {
  apiRequest<SessionDeleteResponse>(`/api/v1/documents/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    fallbackMessage: 'A korábbi dokumentumok törlése sikertelen volt.',
  }).catch((error: unknown) => {
    const status = error instanceof ApiError ? error.status : null
    console.warn(`A korábbi dokumentumok törlése sikertelen volt (HTTP ${status ?? '-'}).`)
  })
}

export function startAudit(
  sessionId: string,
  signal: AbortSignal,
): Promise<BackendAuditStartResponse> {
  return apiRequest<BackendAuditStartResponse>('/api/v1/audits/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: sessionId }),
    signal,
    timeoutMs: AUDIT_REQUEST_TIMEOUT_MS,
    fallbackMessage: 'Az audit indítása sikertelen.',
  })
}

export function fetchAuditStatus(
  taskId: string,
  signal: AbortSignal,
): Promise<BackendAuditStatusResponse> {
  return apiRequest<BackendAuditStatusResponse>(`/api/v1/audits/status/${taskId}`, {
    signal,
    timeoutMs: AUDIT_REQUEST_TIMEOUT_MS,
    fallbackMessage: 'Az audit státusz lekérése sikertelen.',
  })
}

export function fetchAuditReport(taskId: string, signal: AbortSignal): Promise<BackendAuditReport> {
  return apiRequest<BackendAuditReport>(`/api/v1/audits/results/${taskId}`, {
    signal,
    timeoutMs: AUDIT_REQUEST_TIMEOUT_MS,
    fallbackMessage: 'Az audit riport lekérése sikertelen.',
  })
}

/** Risk matrices, exposure estimate and remediation plan for the PDF report. */
export function fetchEnterpriseReport(
  taskId: string,
  signal: AbortSignal,
): Promise<BackendEnterpriseReportPayload> {
  return apiRequest<BackendEnterpriseReportPayload>(`/api/v1/reports/enterprise/${taskId}`, {
    signal,
    timeoutMs: AUDIT_REQUEST_TIMEOUT_MS,
    fallbackMessage: 'A riport adatainak lekérése sikertelen.',
  })
}
