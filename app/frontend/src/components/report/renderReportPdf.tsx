import { pdf } from '@react-pdf/renderer'
import EnterpriseReportPdfDocument, {
  type EnterpriseReportPdfDocumentProps,
} from './EnterpriseReportPdfDocument'

/** Signs that the report font does not have. The renderer would print wrong letters for them. */
const SIGN_SUBSTITUTES: Readonly<Record<string, string>> = {
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇒': '=>',
  '✓': '+',
  '✗': 'x',
  '⚠': '!',
}
const UNPRINTABLE_SIGNS = new RegExp(`[${Object.keys(SIGN_SUBSTITUTES).join('')}]`, 'gu')

/** Copy of a value of JSON data in which every text can be printed. */
function toPrintable<T>(data: T): T {
  return JSON.parse(JSON.stringify(data), (_key, value: unknown) =>
    typeof value === 'string'
      ? value.replace(UNPRINTABLE_SIGNS, (sign) => SIGN_SUBSTITUTES[sign])
      : value,
  )
}

export function renderReportPdf(props: EnterpriseReportPdfDocumentProps): Promise<Blob> {
  return pdf(<EnterpriseReportPdfDocument {...toPrintable(props)} />).toBlob()
}
