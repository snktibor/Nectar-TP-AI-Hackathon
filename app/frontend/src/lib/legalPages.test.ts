import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PdfText } from '../test/pdfText'
import {
  DECREE_45_2025_SECTIONS,
  OECD_2022_CHAPTERS,
  TAO_ACT_SECTIONS,
  type LawSectionPages,
  type OecdChapterPages,
} from './legalPages'

/** Texts of all pages of a PDF that the backend serves. */
async function readLegalPdf(filename: string): Promise<string[]> {
  const path = fileURLToPath(new URL(`../../../backend/rulesets/${filename}`, import.meta.url))
  const pdf = await PdfText.open(path)
  return Promise.all(Array.from({ length: pdf.pageCount }, (_, index) => pdf.text(index)))
}

/** Page on which each paragraph of a chapter starts. Paragraphs are numbered without a gap. */
function findParagraphPages(pages: readonly string[], chapter: number, firstPage: number): number[] {
  const starts: number[] = []
  const chapterEnd = pages.findIndex((_, page) => page > firstPage && isChapterStart(page))
  const lastPage = chapterEnd === -1 ? pages.length : chapterEnd
  for (let page = firstPage; page < lastPage; page += 1) {
    for (const match of pages[page].matchAll(/^\s*(\d{1,2})\.(\d{1,3})\.(?=\s*\S)/gm)) {
      const isNext = Number(match[1]) === chapter && Number(match[2]) === starts.length + 1
      if (isNext) starts.push(page)
    }
  }
  return starts
}

function isChapterStart(page: number): boolean {
  return Object.values(OECD_2022_CHAPTERS).some(({ firstPage }) => firstPage === page)
}

/** First paragraph on each page of a chapter as the table states it. */
function toParagraphPages({ firstPage, lastParagraph, firstParagraphOnPage }: OecdChapterPages): number[] {
  return Array.from({ length: lastParagraph }, (_, index) => {
    const pageCount = firstParagraphOnPage.filter((paragraph) => paragraph <= index + 1).length
    return firstPage + pageCount - 1
  })
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

/**
 * Reads the start pages of the numbered paragraphs of each section in document order, so
 * that references to a section or a paragraph in the running text are not taken for one.
 */
function findSectionPages(pages: readonly string[], sections: readonly string[]): LawSectionPages {
  const text = pages.join('\n')
  const pageStarts: number[] = []
  let pageStart = 0
  for (const page of pages) {
    pageStarts.push(pageStart)
    pageStart += page.length + 1
  }
  const pageAt = (position: number): number =>
    pageStarts.filter((start) => start <= position).length - 1

  let position = 0
  const headings = sections.map((section) => {
    const heading = new RegExp(
      `^[ \\t]*${escapeRegExp(section)}\\.[ \\t]*§(?![ \\t]*-)(?![ \\t]*(?:\\(\\d+[a-z]?\\)[-–]?)+ (?:bekezd|és))`,
      'gm',
    )
    heading.lastIndex = position
    const match = heading.exec(text)
    if (match === null) throw new Error(`The heading of ${section}. § was not found.`)
    position = heading.lastIndex
    return { section, start: match.index, end: position }
  })

  return Object.fromEntries(
    headings.map(({ section, end }, index) => {
      const bodyStart = end - 1
      const body = text.slice(bodyStart, headings[index + 1]?.start)
      const paragraphs: number[] = []
      for (const match of body.matchAll(
        /(?:^|§)[ \t]*(?:\d+[ \t]*)?\((\d{1,2})\)[ \t]*(?=[\dA-ZÁÉÍÓÖŐÚÜŰ„[(])/gm,
      )) {
        const isNext = Number(match[1]) === paragraphs.length + 1
        if (isNext) paragraphs.push(pageAt(bodyStart + match.index))
      }
      // Lists of definitions are numbered as well, but do not start in the line of the heading.
      const headingPage = pageAt(bodyStart)
      return [section, paragraphs[0] === headingPage ? paragraphs : [headingPage]]
    }),
  )
}

describe('OECD Transfer Pricing Guidelines 2022', async () => {
  const pages = await readLegalPdf('oecd_tpg_2022_en.pdf')

  it.each(Object.entries(OECD_2022_CHAPTERS))(
    'has the paragraphs of chapter %s on the stated pages',
    (roman, chapter) => {
      const number = Object.keys(OECD_2022_CHAPTERS).indexOf(roman) + 1
      expect(findParagraphPages(pages, number, chapter.firstPage)).toEqual(toParagraphPages(chapter))
    },
  )

  it.each(Object.entries(OECD_2022_CHAPTERS))(
    'has the sections of chapter %s on the stated pages',
    (_, { sections }) => {
      const misplaced = Object.entries(sections).filter(
        ([section, page]) =>
          !new RegExp(`^\\s*${escapeRegExp(section)}\\.?\\s+[A-Z]`, 'm').test(pages[page]),
      )
      expect(misplaced).toEqual([])
    },
  )
})

describe.each<[string, LawSectionPages]>([
  ['hu_ngm_decree_45_2025.pdf', DECREE_45_2025_SECTIONS],
  ['hu_act_lxxxi_1996_tao.pdf', TAO_ACT_SECTIONS],
])('%s', async (filename, sections) => {
  const pages = await readLegalPdf(filename)

  it('has every section and numbered paragraph on the stated page', () => {
    const inDocumentOrder = Object.keys(sections).sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )
    expect(findSectionPages(pages, inDocumentOrder)).toEqual(sections)
  })
})
