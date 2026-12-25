/** The PDF engine of the report is by far the largest part of the app, so it is loaded on demand. */
export const loadReportRenderer = () => import('./renderReportPdf')
