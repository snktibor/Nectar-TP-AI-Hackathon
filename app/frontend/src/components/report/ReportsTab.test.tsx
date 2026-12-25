import { render, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { failure, installFakeBackend, success, type FakeBackend } from '../../test/fakeBackend'
import {
  AUDIT_TASK_ID,
  createEnterprisePayload,
  createReport,
  createRequiredDocuments,
} from '../../test/fixtures'
import { renderReportPdf } from './renderReportPdf'
import ReportsTab from './ReportsTab'

vi.mock('./renderReportPdf', () => ({ renderReportPdf: vi.fn() }))

const REPORT_URL = 'blob:report'
const documents = createRequiredDocuments()

let backend: FakeBackend
let user: UserEvent
beforeEach(() => {
  // jsdom has no object URLs.
  URL.createObjectURL = vi.fn(() => REPORT_URL)
  URL.revokeObjectURL = vi.fn()
  vi.mocked(renderReportPdf).mockReset().mockResolvedValue(new Blob(['%PDF']))
  backend = installFakeBackend()
  backend.on('GET /reports/enterprise/', () => success(createEnterprisePayload()))
  user = userEvent.setup()
})

function generateButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Jelentés Generálása' })
}

async function openGenerator(): Promise<void> {
  render(<ReportsTab report={createReport()} documents={documents} />)
  await user.click(generateButton())
}

describe('ReportsTab', () => {
  it('needs a finished audit', () => {
    render(<ReportsTab report={null} documents={documents} />)
    expect(generateButton()).toBeDisabled()
  })

  it('offers the finished PDF and frees it when the window is closed', async () => {
    await openGenerator()

    const link = await screen.findByRole('link', { name: 'PDF letöltés' })
    expect(link).toHaveAttribute('href', REPORT_URL)
    expect(link).toHaveAttribute('download', 'NectarTP_Enterprise_Report_11111111_2026-05-12.pdf')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
    expect(backend.calls()).toEqual([`GET /reports/enterprise/${AUDIT_TASK_ID}`])
    expect(renderReportPdf).toHaveBeenCalledExactlyOnceWith({
      payload: createEnterprisePayload(),
      documents,
    })

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(generateButton()).toHaveFocus()
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(REPORT_URL)
  })

  it('explains a failure and can try again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    backend.on('GET /reports/enterprise/', () => failure(500, null))
    await openGenerator()
    expect(await screen.findByRole('alert')).toHaveTextContent(/szerver/i)

    backend.on('GET /reports/enterprise/', () => success(createEnterprisePayload()))
    await user.click(screen.getByRole('button', { name: 'Újrapróbálás' }))
    expect(await screen.findByRole('link', { name: 'PDF letöltés' })).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('drops a file that is finished after the window was closed', async () => {
    let finishRendering = (): void => undefined
    vi.mocked(renderReportPdf).mockReturnValue(
      new Promise((resolve) => {
        finishRendering = () => resolve(new Blob(['%PDF']))
      }),
    )
    await openGenerator()
    await waitFor(() => expect(renderReportPdf).toHaveBeenCalled())
    await user.keyboard('{Escape}')
    finishRendering()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})
