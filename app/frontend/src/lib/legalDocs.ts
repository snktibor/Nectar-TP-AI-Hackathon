import {
  DECREE_45_2025_SECTIONS,
  OECD_2022_CHAPTERS,
  TAO_ACT_SECTIONS,
  type LawSectionPages,
} from './legalPages'

interface LegalLocation {
  /** 0-based PDF page. */
  readonly page: number
  /** False when the reference names a place that the page tables do not contain. */
  readonly isExactPage: boolean
  /** Short text that marks the cited place on the page. */
  readonly highlightHint: string | null
}

export interface LegalReferenceTarget extends LegalLocation {
  /** Id in the backend's legal-source catalog, or null when the catalog has no PDF for it. */
  readonly sourceId: string | null
  readonly filename: string
}

interface LegalSource {
  readonly sourceId: string | null
  readonly filename: string
  /** Leading codes of the references written by the agents, e.g. "OECD_TPG_2022.Ch_I.D". */
  readonly codes: readonly string[]
  /** The same source named in prose, e.g. "45/2025. (XII. 23.) NGM rendelet 6. §". */
  readonly names: readonly RegExp[]
  /** Finds the page of the part that follows the code or the name. */
  readonly locate: (place: string) => LegalLocation
}

const DOCUMENT_START: LegalLocation = { page: 0, isExactPage: false, highlightHint: null }

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']

function toRomanNumeral(chapter: string): string {
  return ROMAN_NUMERALS[Number(chapter) - 1] ?? chapter.toUpperCase()
}

function lastIndexUpTo(sortedNumbers: readonly number[], limit: number): number {
  return sortedNumbers.filter((value) => value <= limit).length - 1
}

function locateInOecd2022(place: string): LegalLocation {
  // "para_1.51-1.106", "paras. 6.32–6.56", "7.6–7.8": the first paragraph decides.
  const paragraph = /(?<![A-Za-z0-9.])(10|[1-9])\.(\d{1,3})(?!\d)/.exec(place)
  if (paragraph) {
    const chapter = OECD_2022_CHAPTERS[toRomanNumeral(paragraph[1])]
    const number = Number(paragraph[2])
    const isExactPage = number >= 1 && number <= chapter.lastParagraph
    const pageOffset = isExactPage ? lastIndexUpTo(chapter.firstParagraphOnPage, number) : 0
    return {
      page: chapter.firstPage + pageOffset,
      isExactPage,
      highlightHint: isExactPage ? `${paragraph[1]}.${number}.` : null,
    }
  }

  // "Ch_VI.B.2.1", "Chapter VI", "Ch. 6"
  const heading = /\bCh(?:apter)?[._\s]*([IVX]+|\d{1,2})\b(?:[.,\s]+([A-Z](?:\.\d+)*)\b)?/i.exec(
    place.replace(/_/g, ' '),
  )
  const chapter = heading ? OECD_2022_CHAPTERS[toRomanNumeral(heading[1])] : undefined
  if (!heading || !chapter) return DOCUMENT_START

  const section = heading[2]?.toUpperCase()
  if (section === undefined) {
    return {
      page: chapter.firstPage,
      isExactPage: true,
      highlightHint: `Chapter ${toRomanNumeral(heading[1])}`,
    }
  }

  const sectionPage: number | undefined = chapter.sections[section]
  return {
    page: sectionPage ?? chapter.firstPage,
    isExactPage: sectionPage !== undefined,
    highlightHint: sectionPage === undefined ? null : `${section}.`,
  }
}

/** Handles "section_4(2)", "4_1", "§18", "31_B", "18. § (2) bek." and "22/A. §". */
function locateInLaw(sections: LawSectionPages, place: string): LegalLocation {
  const match =
    /(\d{1,2})(?:[/_]([A-Z])(?![a-z]))?\s*(?:\.\s*§)?\s*(?:\(\s*(\d{1,2})\s*\)|_(\d{1,2})(?!\d))?/.exec(
      place,
    )
  if (!match) return DOCUMENT_START

  const [, number, letter] = match
  const section = letter ? `${number}/${letter}` : number
  const pages: readonly number[] | undefined = sections[section]
  if (pages === undefined) {
    return { ...DOCUMENT_START, page: sections[number]?.[0] ?? 0 }
  }

  const paragraph = match[3] ?? match[4]
  const paragraphPage: number | undefined =
    paragraph === undefined ? pages[0] : pages[Number(paragraph) - 1]
  const page = paragraphPage ?? pages[0]
  return {
    page,
    isExactPage: paragraphPage !== undefined,
    highlightHint: page === pages[0] ? `${section}. §` : null,
  }
}

/** For sources whose references use fixed ids after the code, e.g. ".tax_rate". */
function locateById(pages: Readonly<Record<string, number>>): LegalSource['locate'] {
  return (place) => {
    const page: number | undefined = pages[place.replace(/^\W+/, '')]
    return page === undefined ? DOCUMENT_START : { page, isExactPage: true, highlightHint: null }
  }
}

const OECD_2022 = {
  sourceId: 'OECD_TPG_2022',
  filename: 'oecd_tpg_2022_en.pdf',
}

const LEGAL_SOURCES: readonly LegalSource[] = [
  {
    ...OECD_2022,
    codes: ['OECD_TPG_2022'],
    names: [/\bOECD\b.*?\bTPG\b/i, /\bOECD\b.*?\bTransfer\s*Pricing(?:\s*Guidelines)?/i],
    locate: locateInOecd2022,
  },
  {
    // The BEPS report itself is not pinned. Its result is the DEMPE part of Chapter VI.
    ...OECD_2022,
    codes: ['BEPS_Actions_8-10', 'BEPS_Actions_8_10'],
    names: [/\bBEPS\b.*?\bActions?\b.*?\b8\b.*?\b10\b/i],
    locate: () => ({ ...locateInOecd2022('6.32'), isExactPage: false }),
  },
  {
    sourceId: 'HU_NGM_DECREE_45_2025',
    filename: 'hu_ngm_decree_45_2025.pdf',
    codes: ['HU_NGM_DECREE_45_2025', '45_2025_NGM', 'NGM_45_2025'],
    names: [/\b45[\s./_-]*2025\b(?:.*?\bNGM\b)?/i, /\(XII\.\s*23\.\)\s*NGM/i],
    locate: (place) => locateInLaw(DECREE_45_2025_SECTIONS, place),
  },
  {
    // Repealed by the 45/2025 decree and not part of the legal-source catalog.
    sourceId: null,
    filename: '32_2017_NGM.pdf',
    codes: ['32_2017_NGM', 'NGM_32_2017'],
    names: [/\b32[\s./_-]*2017\b/i],
    locate: () => DOCUMENT_START,
  },
  {
    sourceId: 'HU_TAO_ACT_1996_LXXXI',
    filename: 'hu_act_lxxxi_1996_tao.pdf',
    codes: ['HU_TAO_ACT_1996_LXXXI', 'HU_Act_LXXXI_1996', 'HU_Act_LXXXI', 'Tao_tv'],
    names: [
      /\b1996\.?\s*évi\s*LXXXI\.?(?:\s*t(?:örvény|v))?/i,
      /\bLXXXI\b.*?\btörvény/i,
      /\bTao\.?\s*(?:tv|törvény)/i,
    ],
    locate: (place) => locateInLaw(TAO_ACT_SECTIONS, place),
  },
  {
    sourceId: 'HU_MAGYAR_KOZLONY_2025_157',
    filename: 'hu_magyar_kozlony_2025_157.pdf',
    codes: ['HU_MAGYAR_KOZLONY_2025_157', 'HU_GAZETTE_2025_157', 'MK_25_157'],
    names: [],
    locate: locateById({ ngm_45_header: 131, tp_scope: 132 }),
  },
  {
    // The pinned file is a one-page print of the web page that links to the guide.
    sourceId: 'HU_NAV_TP_DATA_SERVICE_GUIDE_2024',
    filename: 'hu_nav_transfer_pricing_data_service_guide.pdf',
    codes: [
      'HU_NAV_TP_DATA_SERVICE_GUIDE_2024',
      'NAV_TP_DATA_SERVICE_GUIDE_2024',
      'PM_tajekoztato_TPadatszolg',
    ],
    names: [],
    locate: () => DOCUMENT_START,
  },
  {
    sourceId: 'HU_NAV_INFO_BOOKLET_41_TAO_2026',
    filename: 'hu_nav_corporate_tax_info_booklet_41_2026.pdf',
    codes: ['HU_NAV_INFO_BOOKLET_41_TAO_2026', 'NAV_INFO_BOOKLET_41_TAO_2026'],
    names: [],
    locate: locateById({ arm_length: 14, adjustment: 14, tax_rate: 25 }),
  },
  {
    sourceId: 'OECD_TPG_2010_HU',
    filename: 'oecd_transfer_pricing_guidelines_2010_hu.pdf',
    codes: ['OECD_TPG_2010_HU', 'OECD_TP_GUIDELINES_HU'],
    names: [],
    locate: locateById({
      CH_I: 32,
      CH_II: 62,
      CH_III: 116,
      CH_IV: 144,
      CH_V: 200,
      CH_VI: 210,
      CH_VII: 226,
      CH_VIII: 242,
      CH_IX: 258,
    }),
  },
]

/** Longer texts are no references, and an agent could be misled into writing one that is slow to match. */
const MAX_REFERENCE_LENGTH = 300

function toTarget(source: LegalSource, place: string): LegalReferenceTarget {
  return { sourceId: source.sourceId, filename: source.filename, ...source.locate(place) }
}

/** Finds the document and page of a legal reference, or null when its source is unknown. */
export function resolveLegalReference(reference: string): LegalReferenceTarget | null {
  const text = reference.trim()
  if (text.length > MAX_REFERENCE_LENGTH) return null

  for (const source of LEGAL_SOURCES) {
    const code = source.codes.find((candidate) => text.startsWith(candidate))
    if (code !== undefined) return toTarget(source, text.slice(code.length))
  }

  for (const source of LEGAL_SOURCES) {
    const name = source.names.find((candidate) => candidate.test(text))
    if (name !== undefined) return toTarget(source, text.replace(name, ''))
  }

  return null
}

/** Catalog id of a legal PDF that evidence refers to by its filename. */
export function legalSourceIdForFilename(filename: string): string | null {
  return LEGAL_SOURCES.find((source) => source.filename === filename)?.sourceId ?? null
}
