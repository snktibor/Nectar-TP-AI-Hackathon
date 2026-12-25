import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keyboard behavior of a modal dialog: the focus moves in, stays inside and returns to
 * the opener, Escape closes. The returned ref belongs on the dialog, which needs tabIndex -1.
 */
export function useModalDialog<T extends HTMLElement>(onClose: () => void): RefObject<T> {
  const dialogRef = useRef<T>(null)

  useEffect(() => {
    const opener = document.activeElement
    dialogRef.current?.focus()
    return () => {
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
      if (event.key !== 'Tab' || dialogRef.current === null) return

      const dialog = dialogRef.current
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)]
      const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1]
      const isLeaving =
        document.activeElement === edge ||
        document.activeElement === dialog ||
        !dialog.contains(document.activeElement)
      if (!isLeaving) return

      event.preventDefault()
      const target = event.shiftKey ? focusable[focusable.length - 1] : focusable[0]
      target?.focus()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return dialogRef
}
