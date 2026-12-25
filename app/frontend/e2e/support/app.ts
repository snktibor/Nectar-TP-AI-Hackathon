import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import type { UploadFile } from './documents'
import { API_URL } from './servers'
import { expect } from './test'

/** The first ingest of a run also loads the embedding model. */
export const INGEST_TIMEOUT_MS = 90_000
const NARROW_VIEWPORT = { width: 320, height: 640 }

export async function selectFiles(
  page: Page,
  files: readonly string[] | readonly UploadFile[],
): Promise<void> {
  await page.getByLabel(/Húzd ide a dokumentumokat/).setInputFiles([...files] as string[])
}

export async function submitFiles(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Beolvasás indítása \(5\/5\)/ }).click()
}

export function menuButton(page: Page, name: string): Locator {
  return page.getByRole('navigation', { name: 'Oldal menü' }).getByRole('button', { name })
}

/** Records the backend session of every successful ingest. */
export function recordIngestSessions(page: Page): string[] {
  const sessions: string[] = []
  page.on('response', async (response) => {
    const isIngest = response.request().method() === 'POST' && response.url().endsWith('/ingest')
    if (!isIngest) return
    const { data } = (await response.json()) as { data: { session_id: string } }
    sessions.push(data.session_id)
  })
  return sessions
}

/** Names of the documents that a backend session holds. */
export async function fetchSessionFilenames(page: Page, sessionId: string): Promise<string[]> {
  const response = await page.request.get(`${API_URL}/api/v1/documents/${sessionId}`)
  const { data } = (await response.json()) as { data: { documents: { filename: string }[] } }
  return data.documents.map(({ filename }) => filename)
}

/**
 * Fails when a text leaves the screen or the page can be scrolled sideways at 320 px.
 * Only the wide token table and the pages of a PDF have their own way to deal with it.
 */
export async function expectToFitNarrowScreen(page: Page): Promise<void> {
  const previousViewport = page.viewportSize()
  await page.setViewportSize(NARROW_VIEWPORT)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { clientWidth, scrollWidth } = document.documentElement
        const cutTexts = [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => {
          const hasText = [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          )
          const isExempt = element.closest('table, [data-page-index]') !== null
          const { left, right, width } = element.getBoundingClientRect()
          const isCut = width > 1 && (left < -1 || right > clientWidth + 1)
          return hasText && isCut && !isExempt
        })
        return [
          ...(scrollWidth > clientWidth ? [`page width ${scrollWidth}`] : []),
          ...cutTexts.map((element) => element.textContent),
        ]
      }),
    )
    .toEqual([])
  if (previousViewport !== null) await page.setViewportSize(previousViewport)
}

/** The colored brand name, which has no contrast requirement (WCAG 1.4.3, logotypes). */
const BRAND_NAME_SELECTOR = '[translate="no"]'

/** Fails on violations of WCAG 2.1 A and AA. */
export async function expectToBeAccessible(page: Page): Promise<void> {
  // Entrance animations start transparent, which would count as low contrast.
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    ),
  )
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude(BRAND_NAME_SELECTOR)
    .analyze()
  expect(
    violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
  ).toEqual([])
}
