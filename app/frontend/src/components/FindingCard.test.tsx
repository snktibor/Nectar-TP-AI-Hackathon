import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createBenchmarkRisk,
  createConsistencyError,
  createEvidence,
  createMissingElement,
} from '../test/fixtures'
import type { AnyFinding } from '../types/findings'
import type { CitationTarget } from '../types/viewer'
import FindingCard from './FindingCard'

const onCitationClick = vi.fn<(target: CitationTarget) => void>()
beforeEach(() => {
  onCitationClick.mockClear()
})

function renderCard(entry: AnyFinding): void {
  render(<FindingCard entry={entry} onCitationClick={onCitationClick} />)
}

async function clickButton(name: string | RegExp): Promise<CitationTarget> {
  await userEvent.click(screen.getByRole('button', { name }))
  return onCitationClick.mock.lastCall![0]
}

describe('FindingCard', () => {
  it('shows the severity, the group and the confidence that the backend reports', () => {
    renderCard({ kind: 'consistency', finding: createConsistencyError() })
    expect(screen.getByText('Kritikus')).toBeVisible()
    expect(screen.getByText('Konzisztencia hibák')).toBeVisible()
    expect(screen.getByText('Több dokumentum közt')).toBeVisible()
    expect(screen.getByText('Megbízhatóság: 97%')).toBeVisible()
  })

  it('opens every cited page', async () => {
    renderCard({ kind: 'consistency', finding: createConsistencyError() })
    expect(await clickButton('Mutasd meg hol van')).toMatchObject({
      filename: 'hig_contracts_2024.pdf',
      page: 6,
    })
    expect(await clickButton(/^hig_local_file_2024_faulty\.pdf/)).toMatchObject({
      filename: 'hig_local_file_2024_faulty.pdf',
      page: 11,
    })
  })

  it('leads to the uploaded document before the legal text', async () => {
    const finding = createMissingElement()
    const legal = createEvidence({ source_kind: 'legal', filename: 'oecd_tpg_2022_en.pdf' })
    const attribution = finding.attribution && {
      ...finding.attribution,
      evidence_chunks: [legal, ...finding.attribution.evidence_chunks],
    }
    renderCard({ kind: 'missing', finding: { ...finding, attribution } })
    expect((await clickButton('Mutasd meg hol van')).filename).toBe(
      'hig_local_file_2024_faulty.pdf',
    )
  })

  it('links only the legal references that can be opened', async () => {
    renderCard({ kind: 'consistency', finding: createConsistencyError() })
    expect(await clickButton('OECD_TPG_2022.para_1.51-1.106')).toMatchObject({
      sourceKind: 'legal',
      page: 47,
    })
    expect(screen.getByText('HU_VAT_Act_CXXVII_2007.section_58')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'HU_VAT_Act_CXXVII_2007.section_58' })).toBeNull()
  })

  it('shows the decree without a PDF as plain text', () => {
    renderCard({ kind: 'benchmark', finding: createBenchmarkRisk() })
    expect(screen.getByText('32/2017. (X. 18.) NGM rendelet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /32\/2017/ })).toBeNull()
  })

  it('warns about a finding without evidence', () => {
    const finding = createBenchmarkRisk()
    const attribution = finding.attribution && { ...finding.attribution, evidence_chunks: [] }
    renderCard({ kind: 'benchmark', finding: { ...finding, attribution } })
    expect(screen.getByText(/Hiányzó bizonyíték/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Mutasd meg hol van' })).toBeNull()
    expect(screen.getByText('Érték: 1.19 | Tartomány: 1.05 – 1.1')).toBeVisible()
  })
})
