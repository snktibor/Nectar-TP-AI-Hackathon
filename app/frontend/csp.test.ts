import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, createLogger } from 'vite'
import { describe, expect, it, onTestFinished } from 'vitest'
import { contentSecurityPolicy, contentSecurityPolicyPlugin } from './csp.ts'

function sourcesOf(directive: string, policy: string): string[] {
  const entry = policy.split('; ').find((part) => part.startsWith(`${directive} `))
  return entry?.split(' ').slice(1) ?? []
}

describe('contentSecurityPolicy', () => {
  it.each([
    ['http://127.0.0.1:8000', 'http://127.0.0.1:8000'],
    ['https://api.example.com/base/path/', 'https://api.example.com'],
    ['', '*:8000'],
    ['  ', '*:8000'],
    ['/api', "'self'"],
  ])('allows requests for the API address "%s" to %s', (apiBaseUrl, source) => {
    expect(sourcesOf('connect-src', contentSecurityPolicy(apiBaseUrl))).toEqual([
      "'self'",
      'data:',
      source,
    ])
  })

  it('allows no foreign or inline script', () => {
    const policy = contentSecurityPolicy('http://127.0.0.1:8000')
    expect(sourcesOf('script-src', policy)).toEqual(["'self'", "'wasm-unsafe-eval'"])
    expect(sourcesOf('default-src', policy)).toEqual(["'self'"])
    expect(sourcesOf('object-src', policy)).toEqual(["'none'"])
    expect(sourcesOf('base-uri', policy)).toEqual(["'none'"])
    expect(policy).not.toContain('unsafe-inline')
  })

  it('cannot be extended by the API address', () => {
    expect(contentSecurityPolicy("https://a.example; script-src *")).not.toContain('script-src *')
  })
})

describe('contentSecurityPolicyPlugin', () => {
  /** Builds an empty page and returns it with the warnings of the build. */
  async function buildPage(apiBaseUrl: string): Promise<{ html: string; warnings: string[] }> {
    const root = await mkdtemp(join(tmpdir(), 'csp-'))
    onTestFinished(() => rm(root, { recursive: true }))
    await writeFile(join(root, 'index.html'), '<!doctype html><title>Page</title>')

    const warnings: string[] = []
    const customLogger = createLogger('silent')
    customLogger.warn = (message) => warnings.push(message)
    await build({
      configFile: false,
      root,
      customLogger,
      logLevel: 'silent',
      plugins: [contentSecurityPolicyPlugin(apiBaseUrl)],
    })
    const html = await readFile(join(root, 'dist', 'index.html'), 'utf-8')
    return { html: html.replace(/&#39;/g, "'"), warnings }
  }

  it('writes the policy into the built page', async () => {
    const { html, warnings } = await buildPage('https://api.example.com')
    expect(html).toContain(`content="${contentSecurityPolicy('https://api.example.com')}"`)
    expect(warnings).toEqual([])
  })

  it('warns when the address of the API is unknown', async () => {
    const { warnings } = await buildPage('')
    expect(warnings).toEqual([expect.stringContaining('VITE_API_BASE_URL is not set')])
  })
})
