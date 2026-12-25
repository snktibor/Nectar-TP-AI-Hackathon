import { useCallback, useEffect, useState } from 'react'

type LazyModuleState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly module: T }
  | { readonly status: 'error' }

/**
 * Loads a code-split module. Unlike React.lazy, a failed download can be repeated,
 * so a short network outage does not lose the state of the page.
 */
export function useLazyModule<T>(
  load: () => Promise<T>,
): LazyModuleState<T> & { readonly retry: () => void } {
  const [state, setState] = useState<LazyModuleState<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let isCurrent = true
    setState({ status: 'loading' })
    load()
      .then((module) => {
        if (isCurrent) setState({ status: 'ready', module })
      })
      .catch((error: unknown) => {
        console.warn('Egy modul letöltése sikertelen volt.', error)
        if (isCurrent) setState({ status: 'error' })
      })
    return () => {
      isCurrent = false
    }
  }, [load, attempt])

  const retry = useCallback(() => setAttempt((current) => current + 1), [])
  return { ...state, retry }
}
