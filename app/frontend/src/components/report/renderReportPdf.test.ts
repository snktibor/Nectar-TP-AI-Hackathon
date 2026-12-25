import { Font } from '@react-pdf/renderer'
import { describe, expect, it, vi } from 'vitest'
import type { BackendEnterpriseReportPayload } from '../../lib/backendAudit'
import {
  createConsistencyError,
  createDocument,
  createEnterprisePayload,
  createReport,
  createRequiredDocuments,
} from '../../test/fixtures'
import { PdfText } from '../../test/pdfText'

const RENDER_TIMEOUT_MS = 30_000

// The browser loads the fonts from the address "/fonts", Node from the folder behind it.
const registerFont = Font.register
vi.spyOn(Font, 'register').mockImplementation((font) => {
  if (!('fonts' in font)) throw new Error('The report registers all styles of a font at once.')
  registerFont({ ...font, fonts: font.fonts.map((style) => ({ ...style, src: `public${style.src}` })) })
})
const { renderReportPdf } = await import('./renderReportPdf')

async function renderPages(
  payload: BackendEnterpriseReportPayload,
  documents = createRequiredDocuments(),
): Promise<string[]> {
  const blob = await renderReportPdf({ payload, documents })
  const pdf = await PdfText.open(new Uint8Array(await blob.arrayBuffer()))
  return Promise.all(Array.from({ length: pdf.pageCount }, (_, index) => pdf.text(index)))
}

function createLongPayload(findingCount: number): BackendEnterpriseReportPayload {
  return createEnterprisePayload(
    createReport({
      consistency_errors: Array.from({ length: findingCount }, (_, index) =>
        createConsistencyError({ error_id: `error-${index}`, description: `${index + 1}. eltérés` }),
      ),
      benchmark_risks: [],
      missing_elements: [],
    }),
  )
}

describe('renderReportPdf', () => {
  it('prints the confidentiality notice and the page number on every page after the cover', async () => {
    const pages = await renderPages(createEnterprisePayload())
    expect(pages).toHaveLength(14)
    pages.slice(1).forEach((text, index) => {
      expect(text).toContain(
        `Bizalmas - adózási és transzferár érzékeny információkat tartalmaz. | NECTAR TP | ${index + 2}/14`,
      )
    })
  }, RENDER_TIMEOUT_MS)

  it('lists the real start page of every section, also after long ones', async () => {
    const pages = await renderPages(createLongPayload(45))

    const contents = [...pages[1].matchAll(/^(\d{2} · [^(\n]+?)(?: \(#1-#45\))?\s+(\d+)$/gm)]
    expect(contents).toHaveLength(9)
    for (const [, title, pageNumber] of contents) {
      const startPage = pages.findIndex((text) => text.startsWith(title))
      expect(`${title}: ${pageNumber}`).toBe(`${title}: ${startPage + 1}`)
    }
    // The remediation table of 45 rows needs more than one page, so the later numbers shift.
    expect(pages.length).toBeGreaterThan(11 + 45)
  }, RENDER_TIMEOUT_MS)

  it('writes signs that the font does not have in another way', async () => {
    const report = createReport({ summary: 'Cost-plus 8% ↔ Berry 1,19 → eltérés ⚠' })
    const pages = await renderPages(createEnterprisePayload(report))
    expect(pages[2]).toContain('Cost-plus 8% <-> Berry 1,19 -> eltérés !')
  }, RENDER_TIMEOUT_MS)

  it('prints a filename with markup as plain text', async () => {
    const filename = '<img src=x onerror=alert(1)>.pdf'
    const pages = await renderPages(createEnterprisePayload(), [createDocument({ filename })])
    expect(pages[3]).toContain(filename)
  }, RENDER_TIMEOUT_MS)
})
