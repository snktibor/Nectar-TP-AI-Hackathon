import { readFile } from 'node:fs/promises'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

export interface TextLine {
  readonly text: string
  /** Distance from the left edge of the page in points. */
  readonly left: number
}

/** Reads the text of PDF pages in Node, the way the viewer sees it. */
export class PdfText {
  private constructor(private readonly document: PDFDocumentProxy) {}

  static async open(source: URL | string | Uint8Array): Promise<PdfText> {
    const data = source instanceof Uint8Array ? source : new Uint8Array(await readFile(source))
    return new PdfText(await getDocument({ data, verbosity: 0 }).promise)
  }

  get pageCount(): number {
    return this.document.numPages
  }

  /** Lines of a page by its 0-based index. */
  async lines(pageIndex: number): Promise<TextLine[]> {
    const page = await this.document.getPage(pageIndex + 1)
    const { items } = await page.getTextContent()
    const lines: { text: string; left: number }[] = []
    let isNewLine = true
    for (const item of items) {
      if (!('str' in item)) continue
      if (isNewLine && item.str.trim() !== '') {
        lines.push({ text: '', left: item.transform[4] as number })
        isNewLine = false
      }
      if (lines.length > 0) lines[lines.length - 1].text += item.str
      if (item.hasEOL) isNewLine = true
    }
    return lines
  }

  async text(pageIndex: number): Promise<string> {
    return (await this.lines(pageIndex)).map(({ text }) => text).join('\n')
  }
}
