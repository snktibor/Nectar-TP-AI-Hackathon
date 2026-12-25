import type { Page } from '@playwright/test'
import { createDocument, createRequiredDocuments } from '../src/test/fixtures'
import { menuButton, selectFiles, submitFiles } from './support/app'
import { ALL_SAMPLE_DOCUMENTS, type UploadFile } from './support/documents'
import { fail, stubApi, stubWorkingBackend } from './support/stubs'
import { expect, test } from './support/test'

// These tests answer the API requests themselves, so they do not count for its rate limits.
test.use({ expectedMessages: /^Failed to load resource|sikertelen volt/ })

async function uploadSamples(page: Page): Promise<void> {
  await page.goto('/')
  await selectFiles(page, ALL_SAMPLE_DOCUMENTS)
  await submitFiles(page)
}

test('an unreachable backend keeps the files and the upload can be repeated', async ({ page }) => {
  await stubApi(page, '/**', (route) => route.abort('connectionrefused'))
  await uploadSamples(page)
  await expect(page.getByRole('alert')).toContainText('Kapcsolati hiba történt.')
  await expect(page.getByText('Kiválasztva: 5/5')).toBeVisible()

  await stubWorkingBackend(page)
  await submitFiles(page)
  await expect(page.getByText('Analízis kész')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const { status, code, message } of [
  { status: 413, code: 'FILE_TOO_LARGE', message: 'Az egyik fájl nagyobb 50 MB-nál.' },
  { status: 413, code: null, message: 'A feltöltött fájlok mérete túl nagy' },
  { status: 429, code: 'RATE_LIMITED', message: 'Túl sok kérés érkezett rövid idő alatt.' },
  { status: 500, code: 'INTERNAL_ERROR', message: 'A szerver hibát jelzett (HTTP 500).' },
  { status: 507, code: 'SESSION_STORAGE_FULL', message: 'A szerver átmeneti tárhelye megtelt.' },
]) {
  test(`an upload refused with ${status} ${code ?? 'without a code'} is explained`, async ({ page }) => {
    let uploadCount = 0
    await stubWorkingBackend(page)
    await stubApi(page, '/documents/ingest', (route) => {
      uploadCount += 1
      return fail(route, status, code === null ? null : { code, message: 'English text.' })
    })
    await uploadSamples(page)
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByRole('alert')).not.toContainText('English text.')
    expect(uploadCount).toBe(1)
  })
}

test('a filename with markup is shown as text', async ({ page }) => {
  const name = '<img src=x onerror=alert(1)>.pdf'
  const file: UploadFile = { name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') }
  const documents = createRequiredDocuments().slice(1)
  await stubWorkingBackend(page, [
    createDocument({ filename: name, detected_type: 'other' }),
    ...documents,
  ])
  let hasOpenedDialog = false
  page.on('dialog', (dialog) => {
    hasOpenedDialog = true
    return dialog.dismiss()
  })

  await page.goto('/')
  await selectFiles(page, [file])
  await expect(page.getByTitle(name)).toHaveText(name)
  await selectFiles(page, ALL_SAMPLE_DOCUMENTS.slice(1))
  await submitFiles(page)

  await expect(page.getByRole('alert').getByText(name)).toBeVisible()
  await expect(page.getByTitle(name)).toHaveText(name)
  await expect(page.locator('img[src="x"]')).toHaveCount(0)
  expect(hasOpenedDialog).toBe(false)
})

test('the viewer and the report survive a failed download of their code', async ({ page }) => {
  await stubWorkingBackend(page)
  await page.route('**/assets/*', (route) =>
    /(PdfViewer|renderReportPdf)-/.test(route.request().url()) ? route.abort() : route.fallback(),
  )
  await uploadSamples(page)
  await expect(page.getByText('Analízis kész')).toBeVisible()

  const document = page.getByRole('region', { name: 'Dokumentumok' }).getByRole('button')
  await document.filter({ hasText: 'hig_master_file_2024.pdf' }).click()
  const viewer = page.getByRole('region', { name: 'Dokumentum nézet' })
  await expect(viewer.getByRole('alert')).toContainText('A PDF nem tölthető be')

  await menuButton(page, 'Riport').click()
  await page.getByRole('button', { name: 'Jelentés Generálása' }).click()
  const generator = page.getByRole('dialog')
  await expect(generator.getByRole('alert')).toContainText('A PDF riport elkészítése sikertelen')

  await page.unroute('**/assets/*')
  await generator.getByRole('button', { name: 'Újrapróbálás' }).click()
  await expect(generator.getByRole('link', { name: 'PDF letöltés' })).toBeVisible()
})
