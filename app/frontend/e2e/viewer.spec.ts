import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { selectFiles, submitFiles } from './support/app'
import { ALL_SAMPLE_DOCUMENTS, SAMPLE_DOCUMENTS } from './support/documents'
import { stubApi, stubWorkingBackend } from './support/stubs'
import { expect, test } from './support/test'

// The first PDF names a Japanese font, which not every system has.
test.use({ expectedMessages: /Cannot load system font/ })

/** Opens a PDF as one of the uploaded documents, without the backend. */
async function openPdf(page: Page, path: string): Promise<void> {
  await stubWorkingBackend(page)
  await stubApi(page, '/documents/*/file/*', (route) =>
    route.fulfill({ path, contentType: 'application/pdf' }),
  )
  await page.goto('/')
  await selectFiles(page, ALL_SAMPLE_DOCUMENTS)
  await submitFiles(page)
  await page
    .getByRole('region', { name: 'Dokumentumok' })
    .getByRole('button', { name: 'HIG_Contracts_2024.pdf' })
    .click()
}

function pdfPage(page: Page, index: number): Locator {
  return page.locator(`[data-page-index="${index}"]`)
}

test('a PDF that needs optional parts of the PDF engine is drawn completely', async ({ page }) => {
  await openPdf(page, join(import.meta.dirname, 'support/jpeg2000-and-japanese.pdf'))
  const canvas = pdfPage(page, 0).locator('canvas')
  await expect(canvas).toBeVisible()
  await expect(pdfPage(page, 0).getByText('移転価格文書')).toBeVisible()

  // The JPEG 2000 image has a red left and a blue right half.
  const colors = await canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element
    const row = element.getContext('2d')?.getImageData(0, Math.round(height * 0.4), width, 1).data
    return [0.3, 0.7].map((share) => {
      const start = Math.round(width * share) * 4
      return [...(row?.slice(start, start + 3) ?? [])]
    })
  })
  expect(colors).toEqual([
    [200, 30, 30],
    [30, 60, 200],
  ])
})

test('a new window size keeps the page that the user is reading', async ({ page }) => {
  async function resizeWindow(width: number, visiblePage: Locator): Promise<void> {
    const canvas = visiblePage.locator('canvas')
    const readWidth = (): Promise<number> => canvas.evaluate((element) => element.clientWidth)
    const oldWidth = await readWidth()
    await page.setViewportSize({ width, height: 720 })
    await expect.poll(readWidth).not.toBe(oldWidth)
    await expect(canvas).toBeVisible()
  }

  await openPdf(page, SAMPLE_DOCUMENTS.contracts)
  await page.getByRole('button', { name: 'hig_contracts_2024.pdf p7 #3' }).click()
  const [citedPage, otherPage] = [pdfPage(page, 6), pdfPage(page, 2)]
  await expect(citedPage).toBeInViewport({ ratio: 0.3 })
  await resizeWindow(1100, citedPage)
  await expect(citedPage).toBeInViewport({ ratio: 0.3 })

  await otherPage.evaluate((element) => element.scrollIntoView())
  await resizeWindow(1400, otherPage)
  await expect(otherPage).toBeInViewport({ ratio: 0.3 })
  await expect(citedPage).not.toBeInViewport()
})
