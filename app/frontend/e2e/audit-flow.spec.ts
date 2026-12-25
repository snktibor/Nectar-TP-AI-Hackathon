import { readFile } from 'node:fs/promises'
import type { Locator, Page } from '@playwright/test'
import { PdfText } from '../src/test/pdfText'
import {
  expectToBeAccessible,
  expectToFitNarrowScreen,
  fetchSessionFilenames,
  INGEST_TIMEOUT_MS,
  menuButton,
  recordIngestSessions,
  selectFiles,
  submitFiles,
} from './support/app'
import { ALL_SAMPLE_DOCUMENTS } from './support/documents'
import { API_URL, APP_URL } from './support/servers'
import { expect, test, watchForProblems } from './support/test'

// One upload and one audit serve all tests of this file, see the rate limits in the config.
test.describe.configure({ mode: 'serial' })

/** Worst case of the sample audit, which the app and the PDF report have to state alike. */
const MAX_EXPOSURE = '131 718 100 Ft'

let page: Page
let problems: string[]
let sessions: string[]
let requests: string[]

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext()
  page = await context.newPage()
  problems = watchForProblems(page)
  sessions = recordIngestSessions(page)
  requests = []
  page.on('request', (request) => requests.push(`${request.method()} ${request.url()}`))
  await page.goto('/')
})
test.afterEach(() => {
  expect(problems).toEqual([])
})
test.afterAll(() => page.context().close())

function countRequests(prefix: string): number {
  return requests.filter((request) => request.startsWith(prefix)).length
}

function findingCard(text: string): Locator {
  return page.getByRole('article').filter({ hasText: text })
}

function documentCard(filename: string): Locator {
  return page.getByRole('region', { name: 'Dokumentumok' }).getByRole('button', { name: filename })
}

function pdfPage(index: number): Locator {
  return page
    .getByRole('region', { name: 'Dokumentum nézet' })
    .locator(`[data-page-index="${index}"]`)
}

/** The page is drawn, visible, and the cited text on it is marked. */
async function expectCitedPage(index: number, quote: string): Promise<void> {
  await expect(page.getByText(`Cél: ${index + 1}. oldal`)).toBeVisible()
  await expect(pdfPage(index).locator('canvas')).toBeVisible()
  await expect(pdfPage(index)).toBeInViewport({ ratio: 0.3 })
  await expect(pdfPage(index).locator('.phantom-citation-highlight').first()).toBeVisible()
  const marked = await pdfPage(index).locator('.phantom-citation-highlight').allTextContents()
  expect(marked.join(' ').replace(/\s+/g, ' ')).toContain(quote)
}

test('five accepted documents are audited without another click', async () => {
  test.setTimeout(INGEST_TIMEOUT_MS + 60_000)
  await selectFiles(page, ALL_SAMPLE_DOCUMENTS)
  await expect(page.getByText('Kiválasztva: 5/5')).toBeVisible()
  await submitFiles(page)

  await expect(page.getByText('Feldolgozva: 5/5')).toBeVisible({ timeout: INGEST_TIMEOUT_MS })
  await expect(page.getByText('Kategóriák rendben')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Analízis előrehaladása' })).toBeVisible()
  await expect(page.getByText('Analízis kész')).toBeVisible({ timeout: 30_000 })

  expect(countRequests(`POST ${API_URL}/api/v1/audits/start`)).toBe(1)
  expect(countRequests(`GET ${API_URL}/api/v1/audits/status/`)).toBeGreaterThan(1)
  expect(countRequests(`GET ${API_URL}/api/v1/audits/results/`)).toBe(1)
})

test('the findings can be filtered by severity', async () => {
  const cards = page.getByRole('tabpanel').getByRole('article').filter({ hasText: 'Hivatkozások:' })
  await expect(cards).toHaveCount(9)
  await page.getByRole('button', { name: 'Kritikus', exact: true }).click()
  await expect(cards).toHaveCount(4)
  await page.getByRole('button', { name: 'Alacsony', exact: true }).click()
  await expect(page.getByText('Alacsony szinthez nincs találat')).toBeVisible()
  await page.getByRole('button', { name: 'Mind', exact: true }).click()
  await expect(cards).toHaveCount(9)
})

test('each document shows the number of its findings', async () => {
  const counts = {
    'hig_master_file_2024.pdf': 1,
    'hig_local_file_2024_faulty.pdf': 6,
    'HIG_Contracts_2024.pdf': 4,
    'hig_benchmark_study_2024.pdf': 2,
    'HIG_Invoices_2024.pdf': 2,
  }
  for (const [filename, count] of Object.entries(counts)) {
    await expect(
      documentCard(filename).getByTitle(`${count} megállapítás ehhez a dokumentumhoz`),
    ).toBeVisible()
  }
})

test('the runs of the agents and their tokens are listed', async () => {
  await page.getByRole('tab', { name: 'Ügynök futtatások' }).click()
  await expect(page.getByRole('tabpanel').getByText('Futtatás meta')).toHaveCount(6)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Telemetria' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(8)
  await page.getByRole('tab', { name: 'Megállapítások' }).click()
})

test('a finding opens the cited page with the quote marked', async () => {
  await findingCard('A Local File 5. fejezete')
    .getByRole('button', { name: 'Mutasd meg hol van' })
    .click()
  await expectCitedPage(8, 'aktívan részt vesz')
  await expect(page.getByText('Dokumentum-specifikus megállapítások')).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(6)
})

test('a document can be read with the keyboard', async () => {
  await page.getByRole('button', { name: 'PDF nézet bezárása' }).click()
  await documentCard('HIG_Contracts_2024.pdf').press('Enter')
  await expect(pdfPage(0).locator('canvas')).toBeVisible()
  await expect(pdfPage(8).locator('canvas')).toHaveCount(0)

  await page.getByRole('region', { name: 'Dokumentum oldalai' }).focus()
  await page.keyboard.press('End')
  await expect(pdfPage(8)).toBeInViewport({ ratio: 0.3 })
  await expect(pdfPage(8).locator('canvas')).toBeVisible()
})

test('a second citation moves to another page of the same document', async () => {
  await page.getByRole('button', { name: 'hig_contracts_2024.pdf p7 #1' }).click()
  await expectCitedPage(6, '50.000.000 Ft')
  await page.getByRole('button', { name: 'hig_contracts_2024.pdf p4 #0' }).click()
  await expectCitedPage(3, 'koordinációs támogatást')
})

test('a legal reference opens the cited paragraph of the law', async () => {
  await page.getByRole('button', { name: 'PDF nézet bezárása' }).click()
  const finding = findingCard('A Local File 5. fejezete')
  await finding.getByText('Jogszabályi hivatkozások').click()
  await finding.getByRole('button', { name: 'OECD_TPG_2022.para_1.51-1.106', exact: true }).click()
  await expectCitedPage(47, '1.51')
  expect(countRequests(`GET ${API_URL}/api/v1/legal-sources/OECD_TPG_2022/file`)).toBeGreaterThan(0)
  await expect(page.getByRole('tab', { name: 'Megállapítások' })).toBeVisible()
  await page.getByRole('button', { name: 'PDF nézet bezárása' }).click()
})

test('the decree of the audited tax year is named without a link', async () => {
  const finding = findingCard('A Local File 5. fejezete')
  await expect(finding.getByText('32/2017. (X. 18.) NGM rendelet', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /32\/2017|45\/2025/ })).toHaveCount(0)
})

test('ordinary documents need no optional part of the PDF engine', () => {
  expect(countRequests(`GET ${APP_URL}/assets/PdfViewer-`)).toBeGreaterThan(0)
  expect(countRequests(`GET ${APP_URL}/assets/pdfjs-`)).toBe(0)
})

test('the summary is calculated from the report', async () => {
  await menuButton(page, 'Analízis').click()
  const tiles = {
    'Becsült NAV-kitettség': MAX_EXPOSURE,
    'Összes megállapítás': '9',
    'IQR feletti eltérés': '+8,2%',
    'Kritikus finding': '4',
    'Sikeres ágens futás': '6/6',
    'Vizsgált dokumentumok': '5/5',
  }
  for (const [label, value] of Object.entries(tiles)) {
    await expect(page.getByRole('article').filter({ hasText: label })).toContainText(value)
  }
})

test('the statistics fit into the narrow column of a small desktop', async () => {
  const defaultViewport = page.viewportSize()
  await page.setViewportSize({ width: 1024, height: 768 })
  const summary = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Analízis eredmény összefoglaló' }),
  })
  const findCutTexts = (): Promise<(string | null)[]> =>
    summary.locator('article p').evaluateAll((texts) =>
      texts
        .filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)
        .map(({ textContent }) => textContent),
    )
  await expect(summary.locator('article')).toHaveCount(6)
  await expect.poll(findCutTexts).toEqual([])
  if (defaultViewport !== null) await page.setViewportSize(defaultViewport)
})

test('the report is downloaded as a complete PDF', async () => {
  await menuButton(page, 'Riport').click()
  await page.getByRole('button', { name: 'Jelentés Generálása' }).click()
  const downloadStarted = page.waitForEvent('download')
  await page.getByRole('link', { name: 'PDF letöltés' }).click({ timeout: 30_000 })
  const download = await downloadStarted
  expect(download.suggestedFilename()).toMatch(/^NectarTP_Enterprise_Report_.+\.pdf$/)

  const content = await readFile(await download.path())
  expect(content.subarray(0, 4).toString()).toBe('%PDF')
  const pdf = await PdfText.open(new Uint8Array(content))
  expect(pdf.pageCount).toBeGreaterThanOrEqual(20)
  const summaryPage = (await pdf.text(2)).replace(/\s+/g, ' ')
  expect(summaryPage).toContain(`MAX. NAV KITETTSÉG ${MAX_EXPOSURE}`)
  const findingPages = await Promise.all(
    Array.from({ length: pdf.pageCount }, (_, index) => pdf.text(index)),
  )
  const findings = findingPages.filter((text) => text.startsWith('05 · ')).join(' ')
  // The general advice names the decrees of all tax years, the findings only that of the sample.
  const ownTexts = findings
    .replace(/\s+/g, ' ')
    .replace(/45\/2025 NGM \(2026 előtt kezdődött adóévre a 32\/2017 NGM\)/g, '')
  expect(ownTexts).toContain('32/2017. (X. 18.) NGM rendelet')
  expect(ownTexts).not.toMatch(/45[_/]2025/)
  const lastPage = await pdf.text(pdf.pageCount - 1)
  expect(lastPage).toContain(`${pdf.pageCount}/${pdf.pageCount}`)

  await expectToBeAccessible(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('every view with results is accessible and fits a narrow screen', async () => {
  for (const name of ['Riport', 'Analízis', 'Dokumentumok']) {
    await menuButton(page, name).click()
    await expectToBeAccessible(page)
    await expectToFitNarrowScreen(page)
  }
  for (const name of ['Ügynök futtatások', 'Telemetria', 'Megállapítások']) {
    await page.getByRole('tab', { name }).click()
    await expectToBeAccessible(page)
    await expectToFitNarrowScreen(page)
  }
  await documentCard('HIG_Contracts_2024.pdf').click()
  await expect(pdfPage(0).locator('canvas')).toBeVisible()
  await expectToBeAccessible(page)
  await expectToFitNarrowScreen(page)
  await page.getByRole('button', { name: 'PDF nézet bezárása' }).click()
})

test('a restart deletes the documents from the backend', async () => {
  const [sessionId] = sessions
  expect(await fetchSessionFilenames(page, sessionId)).toHaveLength(5)

  await page.getByRole('button', { name: 'Újrakezdés' }).click()

  await expect(page.getByRole('heading', { name: 'Dokumentum feltöltés' })).toBeVisible()
  await expect(page.getByText('Feltöltésre vár')).toBeVisible()
  await expect.poll(() => fetchSessionFilenames(page, sessionId)).toEqual([])
})
