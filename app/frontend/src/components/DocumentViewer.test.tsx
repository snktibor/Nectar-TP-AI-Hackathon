import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { legalReferenceToCitationTarget } from '../lib/citations'
import { SESSION_ID } from '../test/fixtures'
import type { CitationTarget } from '../types/viewer'
import DocumentViewer from './DocumentViewer'

vi.mock('./viewer/PdfViewer', () => ({
  default: ({ url }: { url: string }) => <p data-testid="pdf">{url}</p>,
}))

const DOCUMENT: CitationTarget = {
  filename: 'hig_contracts_2024.pdf',
  page: 6,
  charStart: null,
  charEnd: null,
  sourceKind: 'document',
  quote: 'A licencdíj 50.000.000 Ft.',
}

function renderViewer(citation: CitationTarget, sessionId: string | null = SESSION_ID): void {
  render(<DocumentViewer citation={citation} sessionId={sessionId} onClose={vi.fn()} />)
}

describe('DocumentViewer', () => {
  it('shows the page of a PDF', async () => {
    renderViewer(DOCUMENT)
    expect(screen.getByRole('heading')).toHaveTextContent('hig_contracts_2024.pdf')
    expect(screen.getByText('Cél: 7. oldal')).toBeVisible()
    expect(await screen.findByTestId('pdf')).toHaveTextContent(`/${SESSION_ID}/file/`)
  })

  it('says when the page of a legal reference is only estimated', () => {
    const target = legalReferenceToCitationTarget('BEPS_Actions_8-10')
    if (target === null) throw new Error('The reference has to be known.')
    renderViewer(target)
    expect(screen.getByRole('heading')).toHaveTextContent('BEPS_Actions_8-10')
    expect(screen.getByText(/Cél: 257\. oldal \(becsült\)/)).toBeVisible()
  })

  it('shows the quote of a Word document, which has no preview', () => {
    renderViewer({ ...DOCUMENT, filename: 'contracts.docx' })
    expect(screen.getByText('Word dokumentum')).toBeVisible()
    expect(screen.getByText('A licencdíj 50.000.000 Ft.')).toBeVisible()
    expect(screen.queryByText(/Cél:/)).toBeNull()
    expect(screen.queryByTestId('pdf')).toBeNull()
  })

  it('points to the official source of a decree without a PDF', () => {
    const target = legalReferenceToCitationTarget('32_2017_NGM.section_4')
    if (target === null) throw new Error('The reference has to be known.')
    renderViewer(target)
    expect(screen.getByText('Jogi hivatkozás')).toBeVisible()
    expect(screen.getByText(/hivatalos Magyar Közlönyben/)).toBeVisible()
  })
})
