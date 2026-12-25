import { beforeEach, describe, expect, it } from 'vitest'
import type { CitationTarget } from '../types/viewer'
import { clearHighlights, highlightCitation } from './quoteHighlight'

const CITATION: CitationTarget = {
  filename: 'hig_contracts_2024.pdf',
  page: 6,
  charStart: null,
  charEnd: null,
  sourceKind: 'document',
  quote: null,
}

let page: HTMLElement
beforeEach(() => {
  page = document.createElement('div')
})

function renderTextLayer(...lines: readonly string[]): void {
  const layer = document.createElement('div')
  layer.className = 'react-pdf__Page__textContent'
  layer.append(
    ...lines.map((line) => {
      const span = document.createElement('span')
      span.textContent = line
      return span
    }),
  )
  page.replaceChildren(layer)
}

function highlight(citation: Partial<CitationTarget>): string[] {
  highlightCitation(page, { ...CITATION, ...citation })
  return [...page.querySelectorAll('.phantom-citation-highlight')].map(
    (span) => span.textContent ?? '',
  )
}

describe('highlightCitation', () => {
  it('marks a quote that is split into other lines and words on the page', () => {
    renderTextLayer('3. § A licenc', 'díj mértéke', '50.000.000  Ft.', 'Más szöveg')
    expect(highlight({ quote: 'A licencdíj mértéke 50.000.000 Ft.' })).toEqual([
      '3. § A licenc',
      'díj mértéke',
      '50.000.000  Ft.',
    ])
  })

  it('finds a long quote by its start when the rest differs', () => {
    renderTextLayer('A licencdíj éves összege a nettó árbevétel két', 'százaléka, azaz más szöveg')
    expect(
      highlight({ quote: 'A licencdíj éves összege a nettó árbevétel két százaléka, ahogy régen.' }),
    ).toContain('A licencdíj éves összege a nettó árbevétel két')
  })

  it('marks the part of the page that is closest to a reworded quote', () => {
    renderTextLayer(...Array.from({ length: 12 }, () => 'töltelék'), 'éves licencdíj 45.000.000 Ft')
    const marked = highlight({ quote: 'licencdíj: 45.000.000' })
    expect(marked).toContain('éves licencdíj 45.000.000 Ft')
    expect(marked).not.toHaveLength(13)
  })

  it('uses the character offsets only on the first page', () => {
    renderTextLayer('első', 'második', 'harmadik')
    expect(highlight({ page: 0, charStart: 5, charEnd: 9 })).toEqual(['második'])
    expect(highlight({ page: 3, charStart: 5, charEnd: 9 })).toEqual([])
  })

  it('marks only the exact marker of a legal reference', () => {
    renderTextLayer('1.51. A functional analysis', 'mentions 1.51. again', 'risk')
    expect(highlight({ label: 'OECD_TPG_2022.para_1.51', quote: '1.51.' })).toEqual([
      '1.51. A functional analysis',
    ])
    expect(highlight({ label: 'OECD_TPG_2022.para_9.99', quote: '9.99.' })).toEqual([])
  })

  it('removes the marks of the last citation', () => {
    renderTextLayer('első idézet', 'második idézet')
    highlight({ quote: 'első idézet' })
    expect(highlight({ quote: 'második idézet' })).toEqual(['második idézet'])
    clearHighlights(page)
    expect(page.querySelectorAll('.phantom-citation-highlight')).toHaveLength(0)
  })
})
