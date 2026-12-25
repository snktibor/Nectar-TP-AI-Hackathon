import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

/** jsdom has no layout, so every observed element counts as visible. */
class VisibleIntersectionObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}

  observe(target: Element): void {
    const entry = { isIntersecting: true, target } as IntersectionObserverEntry
    this.callback([entry], this as unknown as IntersectionObserver)
  }

  disconnect(): void {
    // Nothing is kept between two calls of observe.
  }
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver)
  vi.stubGlobal('matchMedia', () => new EventTarget())
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)
