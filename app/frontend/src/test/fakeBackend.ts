import { vi } from 'vitest'
import type { ErrorDetail } from '../types/api'
import {
  AUDIT_TASK_ID,
  createAuditStatus,
  createDocument,
  createEnterprisePayload,
  createIngestResponse,
  createReport,
  SESSION_ID,
} from './fixtures'

export interface FakeRequest {
  readonly method: string
  /** Path below `/api/v1`, for example `/audits/start`. */
  readonly path: string
  readonly body: BodyInit | null
  readonly signal: AbortSignal | null
}

type Handler = (request: FakeRequest) => Response | Promise<Response>

export interface FakeBackend {
  readonly requests: readonly FakeRequest[]
  /** Answers the requests whose "METHOD /path" starts with the route. The last handler wins. */
  readonly on: (route: string, handler: Handler) => void
  /** The "METHOD /path" of all requests so far. */
  readonly calls: () => string[]
}

const META = { request_id: 'test', timestamp: '2026-05-12T10:00:00Z', api_version: '1' }

export function success(data: unknown): Response {
  return Response.json({ success: true, data, error: null, meta: META })
}

export function failure(status: number, error: ErrorDetail | null): Response {
  return Response.json({ success: false, data: null, error, meta: META }, { status })
}

function ingestedForm(request: FakeRequest): { sessionId: string; filenames: string[] } {
  if (!(request.body instanceof FormData)) throw new Error('An ingest request needs a form.')
  return {
    sessionId: String(request.body.get('session_id')),
    filenames: request.body.getAll('files').map((file) => (file as File).name),
  }
}

/** Backend session ids of the ingest requests, in order. */
export function ingestedSessions(backend: FakeBackend): string[] {
  return backend.requests
    .filter(({ path }) => path === '/documents/ingest')
    .map((request) => ingestedForm(request).sessionId)
}

/**
 * Replaces `fetch` by a backend that accepts every upload and finishes every audit at once.
 * Tests override single routes with `on`.
 */
export function installFakeBackend(): FakeBackend {
  const requests: FakeRequest[] = []
  const handlers: { route: string; handler: Handler }[] = []
  const on: FakeBackend['on'] = (route, handler) => handlers.unshift({ route, handler })

  on('POST /documents/ingest', (request) => {
    const { sessionId, filenames } = ingestedForm(request)
    const documents = filenames.map((filename) => createDocument({ filename }))
    return success(createIngestResponse(documents, sessionId))
  })
  on('DELETE /documents/', () => success({ session_id: SESSION_ID, deleted_documents: 5 }))
  on('POST /audits/start', () =>
    success({
      audit_task_id: AUDIT_TASK_ID,
      session_id: SESSION_ID,
      status: 'pending',
      accepted_at: META.timestamp,
    }),
  )
  on('GET /audits/status/', () => success(createAuditStatus()))
  on('GET /audits/results/', () => success(createReport()))
  on('GET /reports/enterprise/', () => success(createEnterprisePayload()))

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}): Promise<Response> => {
    const request: FakeRequest = {
      method: init.method ?? 'GET',
      path: new URL(url).pathname.replace('/api/v1', ''),
      body: init.body ?? null,
      signal: init.signal ?? null,
    }
    requests.push(request)
    const key = `${request.method} ${request.path}`
    const match = handlers.find(({ route }) => key.startsWith(route))
    if (!match) throw new Error(`No handler for ${key}`)
    return match.handler(request)
  })

  return { requests, on, calls: () => requests.map(({ method, path }) => `${method} ${path}`) }
}
