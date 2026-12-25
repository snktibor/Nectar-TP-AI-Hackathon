import {
  fetchSessionFilenames,
  INGEST_TIMEOUT_MS,
  recordIngestSessions,
  selectFiles,
  submitFiles,
} from './support/app'
import { filenamesOf, renamedDocument, SAMPLE_DOCUMENTS } from './support/documents'
import { expect, test } from './support/test'

test('a duplicate and a wrong file are replaced and leave nothing behind', async ({ page }) => {
  test.setTimeout(2 * INGEST_TIMEOUT_MS + 60_000)
  const { masterFile, localFile, contracts, benchmarkStudy, invoices } = SAMPLE_DOCUMENTS
  const acceptedDocuments = [masterFile, localFile, contracts]
  const sessions = recordIngestSessions(page)

  await page.goto('/')
  await selectFiles(page, [renamedDocument(localFile, 'NectarTP_Report_2024.pdf')])
  await selectFiles(page, acceptedDocuments)
  await selectFiles(page, [renamedDocument(localFile, 'local_file_masolat.pdf')])
  await submitFiles(page)

  await expect(page.getByText('Kategória hiba')).toBeVisible({ timeout: INGEST_TIMEOUT_MS })
  const issues = page.getByRole('alert').getByRole('listitem')
  await expect(issues).toHaveText([
    /^NectarTP_Report_2024\.pdf: riportfájl, nem használható/,
    'Hiányzó kötelező kategória: Benchmark Study.',
    'Hiányzó kötelező kategória: Invoice.',
    /^local_file_masolat\.pdf: többszörös kategória Local File/,
  ])
  await expect(page.getByText('Nem indítható az analízis')).toBeVisible()
  expect(await fetchSessionFilenames(page, sessions[0])).toEqual([
    'NectarTP_Report_2024.pdf',
    ...filenamesOf(acceptedDocuments),
    'local_file_masolat.pdf',
  ])

  // One file is replaced with its own button, the other one through the drop zone.
  const fileChooserOpened = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Fájl csere: local_file_masolat.pdf' }).click()
  await (await fileChooserOpened).setFiles(benchmarkStudy)
  await expect(page.getByText('Fájlcsere folyamatban')).toBeVisible()
  await selectFiles(page, [invoices])

  await expect(page.getByText('Kategóriák rendben')).toBeVisible({ timeout: INGEST_TIMEOUT_MS })
  await expect(page.getByText('Analízis kész')).toBeVisible({ timeout: 30_000 })

  const [oldSession, newSession] = sessions
  expect(newSession).not.toBe(oldSession)
  expect(await fetchSessionFilenames(page, newSession)).toEqual(
    filenamesOf([invoices, ...acceptedDocuments, benchmarkStudy]),
  )
  await expect.poll(() => fetchSessionFilenames(page, oldSession)).toEqual([])
})
