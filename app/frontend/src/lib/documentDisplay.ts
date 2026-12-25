const DOCUMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  master_file: 'Fő Fájl',
  local_file: 'Helyi Fájl',
  benchmark_study: 'Benchmark tanulmány',
  contract: 'Szerződés',
  invoice: 'Számla',
  financial_statement: 'Pénzügyi dokumentum',
  regulatory_document: 'Szabályozási dokumentum',
}

const MAX_DISPLAY_CONFIDENCE_PERCENT = 99

export const MIN_ACCEPTED_CLASSIFICATION_CONFIDENCE = 0.8

const GENERATED_REPORT_FILENAME_PATTERNS = [
  /tp[\W_]*report/i,
  /report[\W_]*tp/i,
  /megfelel.{0,16}jelent/is,
  /tp[\W_]*megfelel/i,
  /nectar[\W_]*tp/i,
]

export function documentTypeLabel(detectedType: string): string {
  return DOCUMENT_TYPE_LABELS[detectedType] ?? 'Egyéb dokumentum'
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function isGeneratedReportFilename(filename: string): boolean {
  const withoutAccents = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return GENERATED_REPORT_FILENAME_PATTERNS.some((pattern) => pattern.test(withoutAccents))
}

export function isClassificationConfidenceAccepted(confidence: number): boolean {
  return confidence >= MIN_ACCEPTED_CLASSIFICATION_CONFIDENCE
}

export function formatConfidencePercent(confidence: number): number {
  return Math.min(Math.max(Math.round(confidence * 100), 0), MAX_DISPLAY_CONFIDENCE_PERCENT)
}
