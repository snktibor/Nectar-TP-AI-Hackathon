import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import { MessagePanel } from './ui/DashboardPrimitives'

interface ErrorBoundaryProps {
  readonly children: ReactNode
}

interface ErrorBoundaryState {
  readonly hasError: boolean
}

/** Shows a message instead of an empty page when rendering fails. */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('A felület megjelenítése sikertelen volt.', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children

    return (
      <main className={[phantomDesign.layout.page, 'h-screen'].join(' ')}>
        <MessagePanel icon={TriangleAlert} title="Váratlan hiba történt">
          <p className="mt-2 text-sm leading-5 text-phantom-muted">
            Töltsd újra az oldalt. A dokumentumokat ezután újra fel kell tölteni.
          </p>
          <button
            type="button"
            onClick={() => globalThis.location.reload()}
            className={[phantomDesign.components.buttonQuiet, 'mt-4 h-9 gap-2 px-3'].join(' ')}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Oldal újratöltése</span>
          </button>
        </MessagePanel>
      </main>
    )
  }
}
