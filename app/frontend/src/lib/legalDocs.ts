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
  /** Id in the backend's legal-source catalog. */
  readonly sourceId: string
  readonly filename: string
}

interface LegalSource {
  readonly sourceId: string
  readonly filename: string
  /** Leading codes of the references written by the agents, e.g. "OECD_TPG_2022.Ch_I.D". */
  readonly codes: readonly string[]
  /** The same source named in prose without accents, e.g. "45/2025. (XII. 23.) NGM rendelet 6. §". */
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

/** Start pages of the chapters in the Hungarian edition of 2010. */
const OECD_2010_HU_CHAPTERS: Readonly<Record<string, number>> = {
  I: 32, II: 62, III: 116, IV: 144, V: 200, VI: 210, VII: 226, VIII: 242, IX: 258,
}

/** Handles ".CH_II" and "II. fejezet". */
function locateInOecd2010Hu(place: string): LegalLocation {
  const chapter = /^\W*(?:CH_)?([IVX]+)\b/.exec(place)
  const page: number | undefined = chapter ? OECD_2010_HU_CHAPTERS[chapter[1]] : undefined
  return page === undefined ? DOCUMENT_START : { page, isExactPage: true, highlightHint: null }
}

/** For sources whose references use fixed ids or labels, e.g. ".tax_rate" or "10.". */
function locateByLabel(...pages: readonly (readonly [string, number])[]): LegalSource['locate'] {
  const pageByLabel = new Map(pages)
  return (place) => {
    const page = pageByLabel.get(place.replace(/^\W+|\W+$/g, ''))
    return page === undefined ? DOCUMENT_START : { page, isExactPage: true, highlightHint: null }
  }
}

const OECD_2022 = {
  sourceId: 'OECD_TPG_2022',
  filename: 'oecd_tpg_2022_en.pdf',
}

/**
 * The names are tried in this order: the Hungarian OECD edition and the gazette come first,
 * because their labels contain the names of the OECD guidelines and of the 45/2025 decree.
 */
const LEGAL_SOURCES: readonly LegalSource[] = [
  {
    sourceId: 'OECD_TPG_2010_HU',
    filename: 'oecd_transfer_pricing_guidelines_2010_hu.pdf',
    codes: ['OECD_TPG_2010_HU', 'OECD_TP_GUIDELINES_HU', '9789264216631-hu'],
    names: [/\bOECD\s+(?:TPG|Transzferar\s+Iranyelvek)\s+\(?(?:HU|magyar valtozat)\b\)?/i],
    locate: locateInOecd2010Hu,
  },
  {
    sourceId: 'HU_MAGYAR_KOZLONY_2025_157',
    filename: 'hu_magyar_kozlony_2025_157.pdf',
    codes: ['HU_MAGYAR_KOZLONY_2025_157', 'HU_GAZETTE_2025_157', 'MK_25_157'],
    names: [/^(?:MK|Magyar\s+Kozlony)\s+2025\/157\b/i],
    locate: locateByLabel(
      ['ngm_45_header', 131],
      ['45/2025. NGM', 131],
      ['tp_scope', 132],
      ['TP rendelet', 132],
    ),
  },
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
    sourceId: 'HU_TAO_ACT_1996_LXXXI',
    filename: 'hu_act_lxxxi_1996_tao.pdf',
    codes: ['HU_TAO_ACT_1996_LXXXI', 'HU_Act_LXXXI_1996', 'HU_Act_LXXXI', 'Tao_tv'],
    names: [
      /\b1996\.?\s*evi\s*LXXXI\.?(?:\s*t(?:orveny|v))?/i,
      /\bLXXXI\b.*?\btorveny/i,
      /\bTao\.?\s*(?:tv|torveny)/i,
    ],
    locate: (place) => locateInLaw(TAO_ACT_SECTIONS, place),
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
    names: [/^NAV\/PM\b/i, /\bTajekoztato a transzferar-adatszolgaltatashoz\b/i],
    locate: () => DOCUMENT_START,
  },
  {
    sourceId: 'HU_NAV_INFO_BOOKLET_41_TAO_2026',
    filename: 'hu_nav_corporate_tax_info_booklet_41_2026.pdf',
    codes: ['HU_NAV_INFO_BOOKLET_41_TAO_2026', 'NAV_INFO_BOOKLET_41_TAO_2026'],
    names: [
      /\b(?:NAV\s+)?41\.\s*(?:informacios\s+)?fuzet\b/i,
      /\bA tarsasagi ado legfontosabb szabalyai\b/i,
    ],
    locate: locateByLabel(
      ['arm_length', 14],
      ['5.13', 14],
      ['adjustment', 15],
      ['tax_rate', 25],
      ['10', 25],
    ),
  },
]

/**
 * The documentation decree for tax years before 2026. The catalog does not have its text, and
 * a reference to it must not open the 45/2025 decree, even when it names that as well.
 */
const DECREE_WITHOUT_PDF = /^(?:az?\s+|[A-Z_]*NGM[_\s]*(?:DECREE_)?)?32[\s./_-]*2017(?!\d)/i

/** Longer texts are no references, and an agent could be misled into writing one that is slow to match. */
const MAX_REFERENCE_LENGTH = 300

function withoutAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '')
}

function toTarget(source: LegalSource, place: string): LegalReferenceTarget {
  return { sourceId: source.sourceId, filename: source.filename, ...source.locate(place) }
}

/** Finds the document and page of a legal reference, or null when there is no PDF of its source. */
export function resolveLegalReference(reference: string): LegalReferenceTarget | null {
  if (reference.length > MAX_REFERENCE_LENGTH) return null
  const text = withoutAccents(reference.trim())
  if (DECREE_WITHOUT_PDF.test(text)) return null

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
