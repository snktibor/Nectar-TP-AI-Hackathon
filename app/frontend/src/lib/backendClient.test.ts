import { describe, expect, it, vi } from 'vitest'
import { failure, installFakeBackend } from '../test/fakeBackend'
import { createFile, SESSION_ID } from '../test/fixtures'
import {
  discardDocumentSession,
  documentFileUrl,
  ingestDocuments,
  legalSourceFileUrl,
} from './backendClient'

describe('file addresses', () => {
  it('cannot be redirected by a filename or a source id', () => {
    expect(documentFileUrl(SESSION_ID, '../../secret?x=1#<b>.pdf')).toBe(
      `http://api.test/api/v1/documents/${SESSION_ID}/file/..%2F..%2Fsecret%3Fx%3D1%23%3Cb%3E.pdf`,
    )
    expect(legalSourceFileUrl('OECD/../x')).toBe(
      'http://api.test/api/v1/legal-sources/OECD%2F..%2Fx/file',
    )
  })
})

describe('ingestDocuments', () => {
  it('sends all files in order under the given session', async () => {
    const backend = installFakeBackend()
    const response = await ingestDocuments(SESSION_ID, [createFile('b.pdf'), createFile('a.pdf')])

    const { body } = backend.requests[0]
    expect((body as FormData).get('session_id')).toBe(SESSION_ID)
    expect(response.documents.map(({ filename }) => filename)).toEqual(['b.pdf', 'a.pdf'])
  })
})

describe('discardDocumentSession', () => {
  it('only logs a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const backend = installFakeBackend()
    backend.on('DELETE /documents/', () => failure(500, null))

    discardDocumentSession(SESSION_ID)

    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce())
    expect(backend.calls()).toEqual([`DELETE /documents/${SESSION_ID}`])
    expect(warn.mock.calls[0][0]).toContain('HTTP 500')
  })
})
