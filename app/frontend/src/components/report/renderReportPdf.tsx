import { Font, pdf } from '@react-pdf/renderer'
import EnterpriseReportPdfDocument, {
  type EnterpriseReportPdfDocumentProps,
} from './EnterpriseReportPdfDocument'
import { REPORT_FONT } from './reportStyles'

/** Common signs that the report font does not have, written in another way. */
const SIGN_SUBSTITUTES: Readonly<Record<string, string>> = {
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇒': '=>',
  '✓': '+',
  '✔': '+',
  '✅': '+',
  '✗': 'x',
  '✘': 'x',
  '❌': 'x',
  '⚠': '!',
  '▪': '•',
  '►': '•',
  // Bullet of the Symbol font, as it is read from Word files.
  '\uf0b7': '•',
  'ﬀ': 'ff',
}
/** Printed for all other signs that the font does not have. */
const UNKNOWN_SIGN = '\ufffd'
/** Accents, control characters, and joiners, which have no shape without the sign before them. */
const SHAPELESS_SIGN = /[\p{M}\p{Cc}\p{Cf}]/u

function substituteSign(sign: string): string {
  if (sign in SIGN_SUBSTITUTES) return SIGN_SUBSTITUTES[sign]
  if (/\s/.test(sign)) return ' '
  return SHAPELESS_SIGN.test(sign) ? '' : UNKNOWN_SIGN
}

/** All signs of the report font. The bold one has the same. */
async function loadFontSigns(): Promise<ReadonlySet<string>> {
  await Font.load({ fontFamily: REPORT_FONT })
  const { data: font } = Font.getFont({ fontFamily: REPORT_FONT })
  if (font === null) throw new Error('The report font is not loaded.')
  return new Set(font.characterSet.map((codePoint) => String.fromCodePoint(codePoint)))
}

/**
 * Copy of a value of JSON data whose texts only have signs of the font. The renderer would
 * print wrong letters for the others.
 */
function toPrintable<T>(data: T, fontSigns: ReadonlySet<string>): T {
  const toPrintableSign = (sign: string): string =>
    sign === '\n' || fontSigns.has(sign) ? sign : substituteSign(sign)

  return JSON.parse(JSON.stringify(data), (_key, value: unknown) =>
    // File names from a Mac have their accents apart from the letters.
    typeof value === 'string' ? Array.from(value.normalize('NFC'), toPrintableSign).join('') : value,
  )
}

export async function renderReportPdf(props: EnterpriseReportPdfDocumentProps): Promise<Blob> {
  const printableProps = toPrintable(props, await loadFontSigns())
  return pdf(<EnterpriseReportPdfDocument {...printableProps} />).toBlob()
}
