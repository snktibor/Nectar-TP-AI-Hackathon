import { render, screen } from '@testing-library/react'
import { expect, it, onTestFinished, vi } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

function BrokenComponent(): JSX.Element {
  throw new Error('render failed')
}

it('shows a message instead of an empty page', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  // React also reports the expected error to the window, which would fill the test output.
  const silenceError = (event: ErrorEvent): void => event.preventDefault()
  globalThis.addEventListener('error', silenceError)
  onTestFinished(() => globalThis.removeEventListener('error', silenceError))

  render(
    <ErrorBoundary>
      <BrokenComponent />
    </ErrorBoundary>,
  )

  expect(screen.getByRole('alert')).toHaveTextContent('Váratlan hiba történt')
  expect(screen.getByRole('button', { name: 'Oldal újratöltése' })).toBeVisible()
  expect(consoleError).toHaveBeenCalledOnce()
})
