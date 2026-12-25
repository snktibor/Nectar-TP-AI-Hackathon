import { describe, expect, it } from 'vitest'
import { failure, installFakeBackend, success } from '../test/fakeBackend'
import { ApiError, apiRequest, toUserFacingApiError } from './api'

const FALLBACK = 'A művelet sikertelen volt.'

async function requestError(respond: () => Response | Promise<Response>): Promise<ApiError> {
  installFakeBackend().on('GET /thing', respond)
  const error: unknown = await apiRequest('/api/v1/thing', { fallbackMessage: FALLBACK }).catch(
    (reason: unknown) => reason,
  )
  if (!(error instanceof ApiError)) throw new Error('The request had to fail with an ApiError.')
  return error
}

describe('apiRequest', () => {
  it('returns the data of the envelope', async () => {
    installFakeBackend().on('GET /thing', () => success({ value: 1 }))
    await expect(apiRequest('/api/v1/thing', { fallbackMessage: FALLBACK })).resolves.toEqual({
      value: 1,
    })
  })

  it.each([
    [507, 'SESSION_STORAGE_FULL', 'tárhelye megtelt'],
    [413, 'FILE_TOO_LARGE', '50 MB'],
    [413, 'REQUEST_TOO_LARGE', '250 MB'],
    [400, 'DUPLICATE_FILENAME', 'azonos a neve'],
    [400, 'INVALID_FILE_CONTENT', 'nem valódi PDF'],
    [500, 'AUDIT_CONFIGURATION_ERROR', 'üzemeltetőhöz'],
  ])('explains HTTP %i with the code %s in Hungarian', async (status, code, text) => {
    const error = await requestError(() => failure(status, { code, message: 'English text' }))
    expect(error).toMatchObject({ status, code, message: expect.stringContaining(text) })
  })

  it.each([
    [413, 'mérete túl nagy'],
    [429, 'Túl sok kérés'],
    [500, 'A szerver hibát jelzett (HTTP 500)'],
    [503, 'A szerver hibát jelzett (HTTP 503)'],
    [422, `${FALLBACK} (HTTP 422)`],
  ])('explains HTTP %i without a known code by its status', async (status, text) => {
    const error = await requestError(() => failure(status, { code: 'NEW_CODE', message: 'x' }))
    expect(error.message).toContain(text)
    expect(error.message).not.toContain('NEW_CODE')
  })

  it('keeps the status of an answer that is not JSON', async () => {
    const error = await requestError(() => new Response('<h1>Bad Gateway</h1>', { status: 502 }))
    expect(error).toMatchObject({ status: 502, code: null, isTransient: true })
    expect(error.message).toContain('HTTP 502')
  })

  it('treats a successful answer without data as a failure', async () => {
    const error = await requestError(() => new Response('ok'))
    expect(error.message).toBe(FALLBACK)
  })

  it('reports a backend that cannot be reached', async () => {
    const error = await requestError(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(error).toMatchObject({ status: null, isTransient: true })
    expect(error.message).toContain('Kapcsolati hiba')
  })

  it('stops waiting after the timeout', async () => {
    installFakeBackend().on(
      'GET /thing',
      ({ signal }) =>
        new Promise((_, reject) =>
          signal?.addEventListener('abort', () => reject(signal.reason as Error)),
        ),
    )
    await expect(
      apiRequest('/api/v1/thing', { fallbackMessage: FALLBACK, timeoutMs: 10 }),
    ).rejects.toThrow('nem válaszolt időben')
  })

  it('passes on the abort of the caller instead of an ApiError', async () => {
    const controller = new AbortController()
    installFakeBackend().on('GET /thing', () => {
      controller.abort()
      return Promise.reject(new DOMException('Aborted', 'AbortError'))
    })
    const error: unknown = await apiRequest('/api/v1/thing', {
      fallbackMessage: FALLBACK,
      signal: controller.signal,
    }).catch((reason: unknown) => reason)
    expect(error).not.toBeInstanceOf(ApiError)
  })
})

describe('ApiError.isTransient', () => {
  it.each([
    [null, true],
    [429, true],
    [500, true],
    [507, true],
    [400, false],
    [404, false],
    [409, false],
    [413, false],
  ])('for the status %s is %s', (status, expected) => {
    expect(new ApiError('x', status).isTransient).toBe(expected)
  })
})

describe('toUserFacingApiError', () => {
  it('hides the text of unexpected errors', () => {
    expect(toUserFacingApiError(new TypeError('x is not a function'), FALLBACK)).toBe(FALLBACK)
    expect(toUserFacingApiError(new ApiError('Magyar szöveg', 429), FALLBACK)).toBe('Magyar szöveg')
  })
})
