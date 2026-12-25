import { beforeEach, describe, expect, it, vi } from 'vitest'
import { failure, installFakeBackend, success, type FakeBackend } from '../test/fakeBackend'
import {
  AUDIT_TASK_ID,
  createAuditStatus,
  createEnterprisePayload,
  createReport,
  SESSION_ID,
} from '../test/fixtures'
import { loadExposureEstimate, runAudit } from './auditRun'

const RUNNING = createAuditStatus({ status: 'in_progress', progress: 40 })

let backend: FakeBackend
beforeEach(() => {
  vi.useFakeTimers()
  backend = installFakeBackend()
  return () => vi.useRealTimers()
})

function countRequests(prefix: string): number {
  return backend.calls().filter((call) => call.startsWith(prefix)).length
}

/** Answers the status requests one after the other. The last answer is repeated. */
function answerStatus(...answers: (() => Response | Promise<Response>)[]): void {
  let index = 0
  backend.on('GET /audits/status/', () => {
    const answer = answers[Math.min(index, answers.length - 1)]
    index += 1
    return answer()
  })
}

describe('runAudit', () => {
  it('follows the audit and returns its report', async () => {
    answerStatus(() => success(RUNNING), () => success(createAuditStatus()))
    const onStatus = vi.fn()
    const run = runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus })

    await vi.runAllTimersAsync()

    await expect(run).resolves.toEqual(createReport())
    expect(onStatus.mock.calls.map(([status]) => status.progress)).toEqual([40, 100])
    expect(countRequests('GET /audits/results/')).toBe(1)
  })

  it('never has two status requests at the same time', async () => {
    let pending = 0
    let mostPending = 0
    const slowAnswer = (status: typeof RUNNING) => async (): Promise<Response> => {
      pending += 1
      mostPending = Math.max(mostPending, pending)
      await new Promise((resolve) => setTimeout(resolve, 5000))
      pending -= 1
      return success(status)
    }
    answerStatus(slowAnswer(RUNNING), slowAnswer(RUNNING), slowAnswer(createAuditStatus()))

    const run = runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus: vi.fn() })
    await vi.runAllTimersAsync()
    await run

    expect(mostPending).toBe(1)
    expect(countRequests('GET /audits/status/')).toBe(3)
    expect(countRequests('GET /audits/results/')).toBe(1)
  })

  it('survives a short outage of the backend', async () => {
    answerStatus(
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => failure(429, null),
      () => failure(503, null),
      () => success(createAuditStatus()),
    )
    const run = runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus: vi.fn() })
    await vi.runAllTimersAsync()
    await expect(run).resolves.toEqual(createReport())
  })

  it.each([
    ['a permanent outage', () => failure(503, null), 4],
    ['an unknown audit', () => failure(404, { code: 'AUDIT_TASK_NOT_FOUND', message: 'x' }), 1],
  ])('gives up after %s', async (_, answer, expectedRequests) => {
    answerStatus(answer)
    const run = runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus: vi.fn() })
    const outcome = expect(run).rejects.toThrow()
    await vi.runAllTimersAsync()
    await outcome
    expect(countRequests('GET /audits/status/')).toBe(expectedRequests)
  })

  it('does not start an audit twice when the start fails', async () => {
    backend.on('POST /audits/start', () => failure(503, null))
    const run = runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus: vi.fn() })
    const outcome = expect(run).rejects.toThrow('HTTP 503')
    await vi.runAllTimersAsync()
    await outcome
    expect(backend.calls()).toEqual(['POST /audits/start'])
  })

  it('explains why the audit failed', async () => {
    const error = { code: 'ALL_AGENTS_FAILED', message: 'All agents failed.' }
    answerStatus(() => success(createAuditStatus({ status: 'failed', error })))
    await expect(
      runAudit(SESSION_ID, { signal: new AbortController().signal, onStatus: vi.fn() }),
    ).rejects.toThrow('Minden AI ügynök hibával állt le')
  })

  it('stops asking after an abort', async () => {
    answerStatus(() => success(RUNNING))
    const controller = new AbortController()
    const run = runAudit(SESSION_ID, { signal: controller.signal, onStatus: vi.fn() })
    const outcome = expect(run).rejects.toThrow()

    await vi.advanceTimersByTimeAsync(4000)
    controller.abort()
    await outcome

    const requestCount = backend.requests.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(backend.requests).toHaveLength(requestCount)
  })
})

describe('loadExposureEstimate', () => {
  it('reads the worst case that the backend calculated', async () => {
    const { signal } = new AbortController()
    await expect(loadExposureEstimate(AUDIT_TASK_ID, signal)).resolves.toEqual({
      status: 'ready',
      maxTotalHuf: 131_718_100,
    })
    expect(backend.calls()).toEqual([`GET /reports/enterprise/${AUDIT_TASK_ID}`])
  })

  it('asks again after a short outage', async () => {
    const { signal } = new AbortController()
    backend.on('GET /reports/enterprise/', () => {
      backend.on('GET /reports/enterprise/', () => success(createEnterprisePayload()))
      return failure(503, null)
    })
    const estimate = loadExposureEstimate(AUDIT_TASK_ID, signal)
    await vi.runAllTimersAsync()
    await expect(estimate).resolves.toMatchObject({ status: 'ready' })
  })

  it.each([
    ['the audit is unknown', () => failure(404, { code: 'AUDIT_TASK_NOT_FOUND', message: 'x' })],
    ['the backend stays away', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the answer has no estimate', () => success({})],
  ])('reports a failure without throwing when %s', async (_, answer) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    backend.on('GET /reports/enterprise/', answer)
    const estimate = loadExposureEstimate(AUDIT_TASK_ID, new AbortController().signal)
    await vi.runAllTimersAsync()
    await expect(estimate).resolves.toEqual({ status: 'failed' })
    expect(warn).toHaveBeenCalledOnce()
  })
})
