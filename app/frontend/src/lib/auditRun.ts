import { ApiError, describeErrorCode } from './api'
import type { BackendAuditReport, BackendAuditStatusResponse } from './backendAudit'
import {
  fetchAuditReport,
  fetchAuditStatus,
  fetchEnterpriseReport,
  startAudit,
} from './backendClient'

const POLL_INTERVAL_MS = 1500
const MAX_ATTEMPTS = 4

function delay(durationMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleAbort = (): void => {
      clearTimeout(timeoutId)
      reject(signal.reason)
    }
    const timeoutId = setTimeout(() => {
      signal.removeEventListener('abort', handleAbort)
      resolve()
    }, durationMs)
    signal.addEventListener('abort', handleAbort, { once: true })
  })
}

/** The audit goes on in the backend, so a short outage must not end the run on the screen. */
async function retryTransientErrors<T>(request: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await request()
    } catch (error) {
      const canRetry = error instanceof ApiError && error.isTransient && attempt < MAX_ATTEMPTS
      if (!canRetry) throw error
      await delay(POLL_INTERVAL_MS, signal)
    }
  }
}

function toAuditError(status: BackendAuditStatusResponse): ApiError {
  const code = status.error?.code ?? null
  return new ApiError(describeErrorCode(code, 'Az audit futása megszakadt.'), 200, code)
}

interface AuditRunOptions {
  /** Aborting it stops the requests and rejects the run. */
  readonly signal: AbortSignal
  readonly onStatus: (status: BackendAuditStatusResponse) => void
}

/** Starts an audit and follows it, one request at a time, until its report is ready. */
export async function runAudit(
  sessionId: string,
  { signal, onStatus }: AuditRunOptions,
): Promise<BackendAuditReport> {
  const { audit_task_id: taskId } = await startAudit(sessionId, signal)

  for (;;) {
    const status = await retryTransientErrors(() => fetchAuditStatus(taskId, signal), signal)
    onStatus(status)
    if (status.status === 'failed') throw toAuditError(status)
    if (status.status === 'completed') {
      return retryTransientErrors(() => fetchAuditReport(taskId, signal), signal)
    }
    await delay(POLL_INTERVAL_MS, signal)
  }
}

/** What the findings of an audit may cost, as the backend estimates it. */
export type ExposureEstimate =
  | { readonly status: 'loading' | 'failed' }
  | { readonly status: 'ready'; readonly maxTotalHuf: number }

/**
 * Loads the worst case, which is also the total in the PDF report. It never rejects,
 * because the results of an audit are complete without it.
 */
export async function loadExposureEstimate(
  taskId: string,
  signal: AbortSignal,
): Promise<ExposureEstimate> {
  try {
    const { financial_estimate: estimate } = await retryTransientErrors(
      () => fetchEnterpriseReport(taskId, signal),
      signal,
    )
    return { status: 'ready', maxTotalHuf: estimate.max_total_huf }
  } catch (error) {
    if (!signal.aborted) console.warn('A NAV-kitettség becslésének lekérése sikertelen volt.', error)
    return { status: 'failed' }
  }
}
