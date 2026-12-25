import { Font } from '@react-pdf/renderer'
import { describe, expect, it, vi } from 'vitest'
import type { BackendEnterpriseReportPayload } from '../../lib/backendAudit'
import {
  createAgentRun,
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

  it('says that there are no finding pages when the audit found nothing', async () => {
    const pages = await renderPages(createLongPayload(0))
    expect(pages[1]).toMatch(/^05 · Részletes megállapítások \(nincs\)\s+-$/m)
    expect(pages.filter((text) => text.startsWith('05 · '))).toHaveLength(0)
  }, RENDER_TIMEOUT_MS)

  it('calls only the result of the mock service mock data', async () => {
    const renderText = async (model: string): Promise<string> => {
      const report = createReport({ agent_runs: [createAgentRun({ model })] })
      return (await renderPages(createEnterprisePayload(report))).join('\n')
    }
    expect(await renderText('claude-sonnet-4-6-mock')).toContain('mock/PoC audit adatokból')
    expect(await renderText('claude-sonnet-4-6')).not.toMatch(/mock|PoC/i)
  }, RENDER_TIMEOUT_MS)

  it('names the tax years of both documentation decrees', async () => {
    const pages = await renderPages(createEnterprisePayload())
    const legalPage = pages.find((text) => text.startsWith('07 · Jogi hivatkozások jegyzéke'))
    const rows = legalPage?.replace(/\s+/g, ' ')
    expect(rows).toContain(
      '45/2025. (XII. 23.) NGM rendelet TP nyilvántartás és adatszolgáltatás ' +
        '2026-tól kezdődő adóévek, választható a 2025-ös helyi dokumentumokra',
    )
    expect(rows).toContain(
      '32/2017. (X. 18.) NGM rendelet TP nyilvántartási kötelezettség 2026 előtt kezdődött adóévek',
    )
  }, RENDER_TIMEOUT_MS)

  it.each([
    ['common signs', 'Cost-plus 8% ↔ Berry 1,19 → eltérés ⚠\ufe0f', 'Cost-plus 8% <-> Berry 1,19 -> eltérés !'],
    ['any other sign', 'Árrés ▲ 5% ◆ 中 😀 vége', 'Árrés \ufffd 5% \ufffd \ufffd \ufffd vége'],
    ['signs from other files', '\uf0b7 Eﬀective\u202frate\t9%', '• Effective rate 9%'],
    ['invisible signs', 'Nettó\u200d árrés\u0007 9%', 'Nettó árrés 9%'],
    ['separate accents', 'Szerzo\u030bde\u0301s u\u0308gylet q\u0308', 'Szerződés ügylet q'],
  ])('prints no wrong letter for %s', async (_, summary, printed) => {
    const pages = await renderPages(createEnterprisePayload(createReport({ summary })))
    expect(pages[2]).toContain(printed)
  }, RENDER_TIMEOUT_MS)

  it('keeps the lines of a text', async () => {
    const report = createReport({ summary: 'Első sor.\nMásodik sor.' })
    const pages = await renderPages(createEnterprisePayload(report))
    expect(pages[2]).toContain('Első sor.\nMásodik sor.')
  }, RENDER_TIMEOUT_MS)

  it('prints a filename with markup as plain text', async () => {
    const filename = '<img src=x onerror=alert(1)>.pdf'
    const pages = await renderPages(createEnterprisePayload(), [createDocument({ filename })])
    expect(pages[3]).toContain(filename)
  }, RENDER_TIMEOUT_MS)
})
