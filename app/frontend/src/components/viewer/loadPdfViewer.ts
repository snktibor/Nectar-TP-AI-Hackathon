import { preload } from '../../lib/preload'

/** Script that parses the PDFs outside of the page. */
export const PDF_WORKER_URL = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

/** The viewer is not part of the first download, because the PDF engine is large. */
export const loadPdfViewer = () => import('./PdfViewer')

/** Makes the first document open faster. */
export function preloadPdfViewer(): void {
  preload(loadPdfViewer)
  preload(() => fetch(PDF_WORKER_URL).then((response) => response.blob()))
}
