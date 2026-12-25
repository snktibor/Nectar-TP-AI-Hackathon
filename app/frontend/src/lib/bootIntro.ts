const INTRO_DURATION_MS = 2500
const MIN_INTRO_DURATION_MS = 900

/**
 * How long the opening animation should run, or 0 when this visit does not need it.
 * The time spent on loading the page counts as part of the intro.
 */
export function remainingIntroDurationMs(): number {
  const isEntryPage = ['/', '/index.html'].includes(globalThis.location.pathname.toLowerCase())
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const isFreshVisit = navigation === undefined || /^(navigate|reload)$/.test(navigation.type)
  if (!isEntryPage || !isFreshVisit) return 0

  return Math.max(MIN_INTRO_DURATION_MS, INTRO_DURATION_MS - performance.now())
}
