import type { Plugin } from 'vite'

/**
 * Without `VITE_API_BASE_URL` the API is on port 8000 of the host of the page. The build does
 * not know that host, and a policy cannot say "the same host, but another port".
 */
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

/** Build only: the dev server needs inline scripts and a websocket for hot reload. */
export function contentSecurityPolicyPlugin(apiBaseUrl: string): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    buildStart() {
      if (apiBaseUrl.trim() === '') {
        this.warn(
          `VITE_API_BASE_URL is not set, so the page may send requests to ${DEFAULT_API_SOURCE}, ` +
            'which is every host. Set it to allow only the host of the API.',
        )
      }
    },
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: contentSecurityPolicy(apiBaseUrl),
        },
        injectTo: 'head-prepend',
      },
    ],
  }
}
