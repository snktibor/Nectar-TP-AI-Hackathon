import { FileWarning, RefreshCw } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import { MessagePanel, Spinner } from '../ui/DashboardPrimitives'

export function PdfLoading(): JSX.Element {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-2 py-16 animate-phantom-fade-in"
    >
      <Spinner className="h-6 w-6" />
      <p className="text-xs text-phantom-subtle animate-phantom-pulse-soft">PDF betöltése…</p>
    </div>
  )
}

interface PdfLoadErrorProps {
  readonly onRetry: () => void
}

export function PdfLoadError({ onRetry }: PdfLoadErrorProps): JSX.Element {
  return (
    <MessagePanel icon={FileWarning} title="A PDF nem tölthető be">
      <p className="mt-2 text-sm leading-5 text-phantom-muted">
        A hivatkozás megmaradt, de a dokumentumfájl most nem érhető el.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className={`${phantomDesign.components.buttonQuiet} mt-4 h-9 gap-2 px-3`}
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Újrapróbálás</span>
      </button>
    </MessagePanel>
  )
}
