export interface CitationTarget {
  readonly filename: string
  /** 0-based PDF page index consumed by react-pdf. */
  readonly page: number
  readonly charStart: number | null
  readonly charEnd: number | null
  readonly sourceKind: 'document' | 'legal'
  readonly quote: string | null
  /** Legal citations only: id of the PDF in the backend catalog, null when it has none. */
  readonly legalSourceId?: string | null
  /** Reference text shown in the viewer header, e.g. "OECD_TPG_2022.Ch_I.D.1". */
  readonly label?: string
  /** False when the page is only the closest known place of the reference. */
  readonly isExactPage?: boolean
}
