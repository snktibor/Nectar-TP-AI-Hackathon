import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy } from './csp.ts'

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
