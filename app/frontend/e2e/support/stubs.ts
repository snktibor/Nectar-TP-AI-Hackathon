import type { Page, Route } from '@playwright/test'
import {
  createAuditStatus,
  createEnterprisePayload,
  createIngestResponse,
  createReport,
} from '../../src/test/fixtures'
import type { ErrorDetail, IngestedDocument } from '../../src/types/api'

const META = { request_id: 'e2e', timestamp: '2026-05-12T10:00:00Z', api_version: '1' }

export function succeed(route: Route, data: unknown): Promise<void> {
  return route.fulfill({ json: { success: true, data, error: null, meta: META } })
}

export function fail(route: Route, status: number, error: ErrorDetail | null = null): Promise<void> {
  return route.fulfill({ status, json: { success: false, data: null, error, meta: META } })
}

/** Handles the requests to a path of the API without the backend. Later stubs come first. */
export async function stubApi(
  page: Page,
  path: string,
  handler: (route: Route) => Promise<void>,
): Promise<void> {
  await page.route(`**/api/v1${path}`, handler)
}

/** A backend that accepts these documents and finishes the audit at once. */
export async function stubWorkingBackend(
  page: Page,
  documents?: readonly IngestedDocument[],
): Promise<void> {
  await stubApi(page, '/**', (route) => fail(route, 404))
  await stubApi(page, '/documents/ingest', (route) => succeed(route, createIngestResponse(documents)))
  await stubApi(page, '/audits/start', (route) => succeed(route, createAuditStatus()))
  await stubApi(page, '/audits/status/*', (route) => succeed(route, createAuditStatus()))
  await stubApi(page, '/audits/results/*', (route) => succeed(route, createReport()))
  await stubApi(page, '/reports/enterprise/*', (route) => succeed(route, createEnterprisePayload()))
}
