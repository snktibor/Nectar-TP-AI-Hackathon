import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { legalSourceIdForFilename, resolveLegalReference } from './legalDocs'

interface CatalogSource {
  readonly source_id: string
  readonly title: string
  readonly citation_label: string
  readonly aliases: readonly { readonly value: string; readonly kind: string }[]
  readonly sections: readonly {
    readonly section_id: string
    readonly citation_label: string
    /** 0-based, null when the PDF does not contain the section. */
    readonly page_hint: number | null
  }[]
}

/** The backend's catalog. The real agents copy their references from it. */
const { sources: CATALOG } = JSON.parse(
  readFileSync(
    new URL('../../../backend/rulesets/official_sources.json', import.meta.url),
    'utf-8',
  ),
) as { readonly sources: readonly CatalogSource[] }

const DECREE = 'HU_NGM_DECREE_45_2025'
const OECD = 'OECD_TPG_2022'
const TAO = 'HU_TAO_ACT_1996_LXXXI'

describe('resolveLegalReference', () => {
  // Pages are 0-based. The first group is what the agents of the mock audit cite.
  it.each([
    ['OECD_TPG_2022.Ch_I.D.1', OECD, 40],
    ['OECD_TPG_2022.para_1.51-1.106', OECD, 47],
    ['OECD_TPG_2022.para_1.60', OECD, 49],
    ['OECD_TPG_2022.para_1.10', OECD, 33],
    ['OECD_TPG_2022.para_7.14', OECD, 319],
    ['OECD_TPG_2022.para_2.59', OECD, 112],
    ['OECD_TPG_2022.para_3.57', OECD, 166],
    ['OECD_TPG_2022.para_3.62', OECD, 167],
    ['OECD_TPG_2022.para_7.6-7.8', OECD, 315],
    ['OECD_TPG_2022.Ch_VI', OECD, 246],
    ['OECD_TPG_2022.para_6.32-6.56', OECD, 256],
    ['OECD_TPG_2022.para_7.14-7.15', OECD, 319],
    ['45_2025_NGM.section_3', DECREE, 2],
    ['45_2025_NGM.section_4(2)', DECREE, 2],
    ['45_2025_NGM.section_6(3)', DECREE, 5],
    ['45_2025_NGM.section_6(4)', DECREE, 6],
    ['45_2025_NGM.section_7(1)', DECREE, 7],
    ['45_2025_NGM.section_8(3)', DECREE, 8],
    ['OECD TPG 1.51–1.106 (functional analysis), 1.60 (risk allocation)', OECD, 47],
    ["OECD TPG 3.57, 3.62 (arm's length range, IQR)", OECD, 166],
    ['OECD TPG 7.6–7.8, 2017', OECD, 315],
    ['OECD TPG Ch. 6, paras. 6.32–6.56', OECD, 256],
    ['45/2025. (XII. 23.) NGM rendelet 4. § (2) bek.', DECREE, 2],
    ['45/2025. (XII. 23.) NGM rendelet 6. § (4) bek.', DECREE, 6],
    ['45/2025. (XII. 23.) NGM rendelet 8. § (3) bek.', DECREE, 8],
    ['1996. évi LXXXI. törvény 18. § (2) bekezdés', TAO, 71],
    ['Tao. tv. 18. § (11)', TAO, 73],
    ['HU_TAO_ACT_1996_LXXXI.§22/A', TAO, 87],
    ['NAV_INFO_BOOKLET_41_TAO_2026.tax_rate', 'HU_NAV_INFO_BOOKLET_41_TAO_2026', 25],
    ['OECD_TPG_2010_HU.CH_V', 'OECD_TPG_2010_HU', 200],
    ['HU_GAZETTE_2025_157.tp_scope', 'HU_MAGYAR_KOZLONY_2025_157', 132],
    ['Magyar Közlöny 2025/157. TP rendelet', 'HU_MAGYAR_KOZLONY_2025_157', 132],
    ['45/2025. NGM 6. § (Magyar Közlöny 2025/157.)', DECREE, 4],
    ['OECD Transzferár irányelvek (HU) III. fejezet', 'OECD_TPG_2010_HU', 116],
    ['NAV 41. információs füzet 10.', 'HU_NAV_INFO_BOOKLET_41_TAO_2026', 25],
  ])('opens %s in %s at page index %i', (reference, sourceId, page) => {
    expect(resolveLegalReference(reference)).toMatchObject({ sourceId, page, isExactPage: true })
  })

  it.each([
    ['BEPS_Actions_8-10', OECD, 256],
    ['BEPS Actions 8–10', OECD, 256],
    ['OECD_TPG_2022.Ch_I.Z.9', OECD, 30],
    ['OECD_TPG_2022.para_1.999', OECD, 30],
    ['OECD_TPG_2022', OECD, 0],
    ['HU_TAO_ACT_1996_LXXXI.31_B', TAO, 162],
    ['45_2025_NGM.section_99', DECREE, 0],
    ['HU_NAV_TP_DATA_SERVICE_GUIDE_2024.anything', 'HU_NAV_TP_DATA_SERVICE_GUIDE_2024', 0],
    ['HU_GAZETTE_2025_157.constructor', 'HU_MAGYAR_KOZLONY_2025_157', 0],
  ])('marks the page of %s as estimated', (reference, sourceId, page) => {
    expect(resolveLegalReference(reference)).toMatchObject({ sourceId, page, isExactPage: false })
  })

  it.each([
    '32/2017. (X. 18.) NGM rendelet',
    'A 32/2017 NGM rendelet (2026-tól 45/2025. (XII. 23.) NGM rendelet)',
    '32_2017_NGM.section_4',
    'NGM_32_2017.section_4',
    'HU_NGM_DECREE_32_2017',
  ])('opens no other decree for "%s", which has no PDF', (reference) => {
    expect(resolveLegalReference(reference)).toBeNull()
  })

  it.each([
    'HU_VAT_Act_CXXVII_2007.section_58',
    '2007. évi CXXVII. tv. (Áfa tv.) 58. § (időszakos elszámolás)',
    '',
    'https://example.com/OECD',
  ])('does not guess a source for "%s"', (reference) => {
    expect(resolveLegalReference(reference)).toBeNull()
  })

  it('refuses a very long text at once', () => {
    const startedAt = performance.now()
    expect(resolveLegalReference('BEPS Action 8 '.repeat(600))).toBeNull()
    expect(performance.now() - startedAt).toBeLessThan(100)
  })
})

describe('references of the legal-source catalog', () => {
  const sources = CATALOG.flatMap(({ source_id: sourceId, title, citation_label: label, aliases }) => [
    [sourceId, sourceId],
    [title, sourceId],
    [label, sourceId],
    ...aliases.filter(({ kind }) => kind !== 'filename').map(({ value }) => [value, sourceId]),
  ])
  it.each(sources)('finds the source of "%s"', (reference, sourceId) => {
    expect(resolveLegalReference(reference)).toMatchObject({ sourceId, page: 0, isExactPage: false })
  })

  const sections = CATALOG.flatMap(({ source_id: sourceId, sections }) =>
    sections.flatMap(({ section_id: id, citation_label: label, page_hint: page }) => {
      // Two parts of one chapter have the label of the chapter, which starts with the first part.
      const chapter = sections.find((section) => section.citation_label === label)
      return [
        { reference: id, sourceId, page },
        { reference: label, sourceId, page: chapter?.page_hint ?? null },
      ]
    }),
  )
  it.each(sections)('opens "$reference" at page index $page', ({ reference, sourceId, page }) => {
    expect(resolveLegalReference(reference)).toMatchObject(
      page === null ? { sourceId, isExactPage: false } : { sourceId, page, isExactPage: true },
    )
  })
})

describe('legalSourceIdForFilename', () => {
  it('finds the catalog id of a legal PDF', () => {
    expect(legalSourceIdForFilename('hu_ngm_decree_45_2025.pdf')).toBe(DECREE)
    expect(legalSourceIdForFilename('hig_contracts_2024.pdf')).toBeNull()
  })
})
