/** Where the API is when `VITE_API_BASE_URL` is not set: port 8000 of the host of the page. */
const DEFAULT_API_SOURCE = '*:8000'

function apiSource(apiBaseUrl: string): string {
  if (apiBaseUrl === '') return DEFAULT_API_SOURCE
  return URL.canParse(apiBaseUrl) ? new URL(apiBaseUrl).origin : "'self'"
}

/**
 * Content Security Policy of the built page. Everything comes from the app itself,
 * except the answers of the API.
 */
export function contentSecurityPolicy(apiBaseUrl: string): string {
  const directives: Readonly<Record<string, string>> = {
    'default-src': "'self'",
    // The layout engine of the PDF report is WebAssembly that it reads from a data URL.
    'script-src': "'self' 'wasm-unsafe-eval'",
    'connect-src': `'self' data: ${apiSource(apiBaseUrl.trim())}`,
    'object-src': "'none'",
    'frame-src': "'none'",
    'base-uri': "'none'",
    'form-action': "'none'",
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources}`)
    .join('; ')
}
