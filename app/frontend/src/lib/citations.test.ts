import { describe, expect, it } from 'vitest'
import { createEvidence } from '../test/fixtures'
import {
  documentPreviewTarget,
  evidenceChunkToCitationTarget,
  formatEvidencePage,
  isDocumentEvidence,
  legalReferenceToCitationTarget,
} from './citations'

describe('evidenceChunkToCitationTarget', () => {
  it('turns the page label of the backend into a page index', () => {
    expect(evidenceChunkToCitationTarget(createEvidence({ page: 9 })).page).toBe(8)
    expect(evidenceChunkToCitationTarget(createEvidence({ page: 0 })).page).toBe(0)
    expect([formatEvidencePage(9), formatEvidencePage(0)]).toEqual(['p9', 'p1'])
  })

  it('uses the fallback quote only when the evidence has none', () => {
    const quoted = evidenceChunkToCitationTarget(createEvidence({ quote: 'idézet' }), 'leírás')
    const unquoted = evidenceChunkToCitationTarget(createEvidence({ quote: null }), 'leírás')
    expect([quoted.quote, unquoted.quote]).toEqual(['idézet', 'leírás'])
  })

  it('finds the legal source by its id or by its filename', () => {
    const chunk = { source_kind: 'legal', filename: 'oecd_tpg_2022_en.pdf', page: 34 } as const
    expect(evidenceChunkToCitationTarget(createEvidence(chunk))).toMatchObject({
      sourceKind: 'legal',
      legalSourceId: 'OECD_TPG_2022',
      page: 33,
    })
    expect(
      evidenceChunkToCitationTarget(createEvidence({ ...chunk, source_id: 'OTHER' })).legalSourceId,
    ).toBe('OTHER')
  })

  it('counts evidence without a source kind as a document', () => {
    expect(isDocumentEvidence(createEvidence({ source_kind: undefined }))).toBe(true)
    expect(isDocumentEvidence(createEvidence({ source_kind: 'legal' }))).toBe(false)
  })
})

describe('other targets', () => {
  it('keeps the text of a legal reference as the label', () => {
    expect(legalReferenceToCitationTarget('OECD_TPG_2022.para_1.10')).toMatchObject({
      label: 'OECD_TPG_2022.para_1.10',
      sourceKind: 'legal',
      page: 33,
      isExactPage: true,
    })
    expect(legalReferenceToCitationTarget('HU_VAT_Act_CXXVII_2007.section_58')).toBeNull()
  })

  it('previews a document from its first page', () => {
    expect(documentPreviewTarget('a.pdf')).toMatchObject({ filename: 'a.pdf', page: 0, quote: null })
  })
})
