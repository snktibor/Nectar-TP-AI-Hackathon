import { useCallback, useEffect, useState } from 'react'
import { loadReportRenderer } from '../components/report/loadReportRenderer'
import { toUserFacingApiError } from '../lib/api'
import { fetchEnterpriseReport } from '../lib/backendClient'
import type { IngestedDocument } from '../types/api'

type ReportFileState =
  /** The report data and the PDF engine are being downloaded. */
  | { readonly status: 'loading' }
  /** The pages are being drawn. */
  | { readonly status: 'rendering' }
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'failed'; readonly message: string }

export type ReportFile = ReportFileState & { readonly retry: () => void }

/** Prepares the PDF report of an audit. Its object URL lives as long as the calling component. */
export function useReportFile(
  auditTaskId: string,
  documents: readonly IngestedDocument[],
): ReportFile {
  const [state, setState] = useState<ReportFileState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let url: string | null = null

    async function prepare(): Promise<void> {
      setState({ status: 'loading' })
      const [payload, { renderReportPdf }] = await Promise.all([
        fetchEnterpriseReport(auditTaskId, controller.signal),
        loadReportRenderer(),
      ])
      if (controller.signal.aborted) return

      setState({ status: 'rendering' })
      const blob = await renderReportPdf({ payload, documents })
      if (controller.signal.aborted) return

      url = URL.createObjectURL(blob)
      setState({ status: 'ready', url })
    }

    prepare().catch((error: unknown) => {
      if (controller.signal.aborted) return
      console.warn('A PDF riport elkészítése sikertelen volt.', error)
      setState({
        status: 'failed',
        message: toUserFacingApiError(error, 'A PDF riport elkészítése sikertelen volt.'),
      })
    })

    return () => {
      controller.abort()
      if (url !== null) URL.revokeObjectURL(url)
    }
  }, [auditTaskId, documents, attempt])

  const retry = useCallback(() => setAttempt((current) => current + 1), [])
  return { ...state, retry }
}
