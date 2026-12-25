import { useCallback, useEffect, useRef, useState } from 'react'
import { toUserFacingApiError } from '../lib/api'
import { loadExposureEstimate, runAudit, type ExposureEstimate } from '../lib/auditRun'
import type { BackendAuditReport, BackendAuditStatusResponse } from '../lib/backendAudit'

interface AuditRunState {
  readonly phase: 'idle' | 'starting' | 'polling' | 'completed' | 'failed'
  readonly status: BackendAuditStatusResponse | null
  readonly report: BackendAuditReport | null
  /** Loaded after the report. */
  readonly exposure: ExposureEstimate
  readonly errorMessage: string | null
}

export interface AuditRun extends AuditRunState {
  /** Starts an audit of a session. A run that is still in progress is dropped. */
  readonly start: (sessionId: string) => void
  /** Drops the run and its results. */
  readonly reset: () => void
}

const IDLE_STATE: AuditRunState = {
  phase: 'idle',
  status: null,
  report: null,
  exposure: { status: 'loading' },
  errorMessage: null,
}

export function useAuditRun(): AuditRun {
  const [state, setState] = useState<AuditRunState>(IDLE_STATE)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const reset = useCallback(() => {
    controllerRef.current?.abort()
    setState(IDLE_STATE)
  }, [])

  const start = useCallback((sessionId: string) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const { signal } = controller

    const update = (changes: Partial<AuditRunState>): void => {
      if (!signal.aborted) setState((current) => ({ ...current, ...changes }))
    }

    setState({ ...IDLE_STATE, phase: 'starting' })
    runAudit(sessionId, {
      signal,
      onStatus: (status) => update({ phase: 'polling', status }),
    })
      .then(async (report) => {
        update({ phase: 'completed', report })
        update({ exposure: await loadExposureEstimate(report.audit_task_id, signal) })
      })
      .catch((error: unknown) =>
        update({
          phase: 'failed',
          errorMessage: toUserFacingApiError(error, 'Az analízis hiba miatt megszakadt.'),
        }),
      )
  }, [])

  return { ...state, start, reset }
}
