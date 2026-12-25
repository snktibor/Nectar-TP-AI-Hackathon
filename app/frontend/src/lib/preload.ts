/**
 * Starts a download before its result is needed, so that the browser has it in its cache.
 * After a failure, the first real use tries again.
 */
export function preload(load: () => Promise<unknown>): void {
  load().catch((error: unknown) => console.warn('Egy előtöltés sikertelen volt.', error))
}
