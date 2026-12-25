import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { preloadPdfViewer } from './components/viewer/loadPdfViewer'
import {
  failure,
  ingestedSessions,
  installFakeBackend,
  success,
  type FakeBackend,
} from './test/fakeBackend'
import {
  createAuditStatus,
  createConsistencyError,
  createDocument,
  createFile,
  createIngestResponse,
  createReport,
  createRequiredDocuments,
  REQUIRED_FILENAMES,
} from './test/fixtures'
import type { IngestedDocument } from './types/api'

vi.mock('./components/viewer/loadPdfViewer', () => ({
  loadPdfViewer: () =>
    Promise.resolve({
      default: ({ url, targetPage }: { url: string; targetPage: number }) => (
        <p data-testid="pdf">{`${url} @ ${targetPage}`}</p>
      ),
    }),
  preloadPdfViewer: vi.fn(),
}))

const requiredFiles = REQUIRED_FILENAMES.map((name) => createFile(name))

let backend: FakeBackend
let user: UserEvent
beforeEach(() => {
  // The opening animation only runs on the entry page.
  globalThis.history.replaceState(null, '', '/test')
  backend = installFakeBackend()
  user = userEvent.setup()
  vi.mocked(preloadPdfViewer).mockClear()
  render(<App />)
})

async function selectFiles(files: readonly File[]): Promise<void> {
  await user.upload(screen.getByLabelText(/Húzd ide a dokumentumokat/), [...files])
}

async function uploadFiles(files: readonly File[] = requiredFiles): Promise<void> {
  await selectFiles(files)
  await user.click(screen.getByRole('button', { name: /Beolvasás indítása \(5\/5\)/ }))
}

/** Answers the next ingest request with these documents. */
function answerIngestWith(documents: readonly IngestedDocument[]): void {
  backend.on('POST /documents/ingest', () => success(createIngestResponse(documents)))
}

function countCalls(prefix: string): number {
  return backend.calls().filter((call) => call.startsWith(prefix)).length
}

function openTab(name: string): Promise<void> {
  const menu = within(screen.getByRole('navigation', { name: 'Oldal menü' }))
  return user.click(menu.getByRole('button', { name }))
}

describe('upload', () => {
  it('audits five accepted documents without another click', async () => {
    await uploadFiles()

    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()
    expect(screen.getByText('Feldolgozva: 5/5')).toBeVisible()
    const [sessionId] = ingestedSessions(backend)
    const start = backend.requests.find(({ path }) => path === '/audits/start')
    expect(start?.body).toBe(JSON.stringify({ session_id: sessionId }))
    expect(countCalls('DELETE')).toBe(0)
    expect(preloadPdfViewer).toHaveBeenCalledOnce()

    const localFile = screen.getByRole('button', { name: /hig_local_file_2024_faulty\.pdf Helyi/ })
    expect(within(localFile).getByTitle('2 megállapítás ehhez a dokumentumhoz')).toBeVisible()
  })

  it('keeps the selected files while another tab is open', async () => {
    await selectFiles(requiredFiles.slice(0, 3))
    await openTab('Analízis')
    await openTab('Dokumentumok')
    expect(screen.getByText('Kiválasztva: 3/5')).toBeVisible()
  })

  it('shows the results of an upload that finished behind another tab', async () => {
    let finishUpload = (): void => undefined
    backend.on(
      'POST /documents/ingest',
      () =>
        new Promise((resolve) => {
          finishUpload = () => resolve(success(createIngestResponse()))
        }),
    )
    await uploadFiles()
    await openTab('Riport')
    finishUpload()
    await openTab('Dokumentumok')
    expect(await screen.findByText('Feldolgozva: 5/5')).toBeVisible()
  })

  it('shows a filename with markup as text', async () => {
    const name = '<img src=x onerror=alert(1)>.pdf'
    await selectFiles([createFile(name)])
    expect(screen.getByText(name)).toBeVisible()
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('failed upload', () => {
  it('explains a full server and sends the files again only on request', async () => {
    backend.on('POST /documents/ingest', () =>
      failure(507, { code: 'SESSION_STORAGE_FULL', message: 'Session storage is full.' }),
    )
    await uploadFiles()

    expect(await screen.findByRole('alert')).toHaveTextContent('tárhelye megtelt')
    expect(screen.getByText('Kiválasztva: 5/5')).toBeVisible()
    expect(countCalls('POST /documents/ingest')).toBe(1)

    answerIngestWith(createRequiredDocuments())
    await user.click(screen.getByRole('button', { name: /Beolvasás indítása/ }))
    expect(await screen.findByText('Feldolgozva: 5/5')).toBeVisible()

    const [firstSession, secondSession] = ingestedSessions(backend)
    expect(secondSession).not.toBe(firstSession)
    expect(countCalls('DELETE')).toBe(1)
    expect(backend.calls()).toContain(`DELETE /documents/${firstSession}`)
  })

  it('returns to the selection when a file is removed', async () => {
    backend.on('POST /documents/ingest', () => failure(500, null))
    await uploadFiles()
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: `Eltávolítás: ${REQUIRED_FILENAMES[0]}` }))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Kiválasztva: 4/5')).toBeVisible()
  })
})

describe('documents that need replacement', () => {
  const duplicate = createDocument({ filename: 'copy.pdf', detected_type: 'local_file' })
  const withDuplicate = [...createRequiredDocuments().slice(0, 4), duplicate]
  const uploadedFiles = [...requiredFiles.slice(0, 4), createFile('copy.pdf')]

  function lastSentFilenames(): string[] {
    const { body } = backend.requests.filter(({ path }) => path === '/documents/ingest').slice(-1)[0]
    return ((body as FormData).getAll('files') as File[]).map(({ name }) => name)
  }

  async function uploadWithDuplicate(): Promise<void> {
    answerIngestWith(withDuplicate)
    await uploadFiles(uploadedFiles)
    await screen.findByText('Kategória hiba')
  }

  it('sends the whole corrected set under a new session and drops the old one', async () => {
    await uploadWithDuplicate()
    expect(screen.getByRole('alert')).toHaveTextContent('Hiányzó kötelező kategória: Invoice.')
    expect(screen.getByText('Nem indítható az analízis')).toBeVisible()
    expect(countCalls('POST /audits/start')).toBe(0)

    answerIngestWith(createRequiredDocuments())
    await selectFiles([requiredFiles[4]])
    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()

    const [oldSession, newSession] = ingestedSessions(backend)
    expect(lastSentFilenames()).toEqual(REQUIRED_FILENAMES)
    expect(newSession).not.toBe(oldSession)
    expect(backend.calls().filter((call) => call.startsWith('DELETE'))).toEqual([
      `DELETE /documents/${oldSession}`,
    ])
    const start = backend.requests.find(({ path }) => path === '/audits/start')
    expect(start?.body).toBe(JSON.stringify({ session_id: newSession }))
  })

  it('keeps a good file when a doubtful copy of it comes first', async () => {
    const [invoiceName, goodNames] = [REQUIRED_FILENAMES[4], REQUIRED_FILENAMES.slice(0, 4)]
    const copy = createDocument({ filename: 'copy.pdf', detected_type: 'local_file', confidence: 0.6 })
    answerIngestWith([copy, ...createRequiredDocuments().slice(0, 4)])
    await uploadFiles([createFile('copy.pdf'), ...requiredFiles.slice(0, 4)])
    await screen.findByText('Kategória hiba')
    expect(screen.getAllByRole('button', { name: /^Fájl csere: / })).toHaveLength(1)

    answerIngestWith(createRequiredDocuments())
    await selectFiles([createFile(invoiceName)])

    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()
    expect(lastSentFilenames()).toEqual([invoiceName, ...goodNames])
  })

  it('can be dropped by starting again', async () => {
    await uploadWithDuplicate()
    await user.click(screen.getByRole('button', { name: 'Újrakezdés' }))

    expect(screen.getByRole('heading', { name: 'Dokumentum feltöltés' })).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(backend.calls()).toContain(`DELETE /documents/${ingestedSessions(backend)[0]}`)
  })

  it('keeps the old session when the corrected set cannot be uploaded', async () => {
    await uploadWithDuplicate()
    backend.on('POST /documents/ingest', () => failure(429, null))
    await selectFiles([requiredFiles[4]])

    expect(await screen.findByText(/Túl sok kérés érkezett/)).toBeVisible()
    const [oldSession, failedSession] = ingestedSessions(backend)
    expect(backend.calls()).toContain(`DELETE /documents/${failedSession}`)
    expect(backend.calls()).not.toContain(`DELETE /documents/${oldSession}`)
  })

  it('does not get stuck when a file is removed during the replacement', async () => {
    answerIngestWith(
      withDuplicate.map((document, slot) =>
        slot === 0 ? { ...document, status: 'failed', detected_type: 'unknown' } : document,
      ),
    )
    await uploadFiles(uploadedFiles)
    await screen.findByText('Kategória hiba')
    await selectFiles([createFile('new_master_file.pdf')])
    expect(screen.getByText('Fájlcsere folyamatban')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Eltávolítás: copy.pdf' }))
    await selectFiles([requiredFiles[4]])

    expect(screen.getByRole('button', { name: /Beolvasás indítása \(5\/5\)/ })).toBeEnabled()
  })

  it('cannot open a file that the backend could not read', async () => {
    answerIngestWith([
      createDocument({ filename: 'broken.pdf', status: 'failed', detected_type: 'unknown' }),
      ...createRequiredDocuments().slice(1),
    ])
    await uploadFiles()

    expect(await screen.findByText('Feldolgozás meghiúsult.')).toBeVisible()
    expect(screen.getByRole('button', { name: /hig_local_file/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /^broken\.pdf/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Fájl csere: broken.pdf' })).toBeVisible()
  })
})

describe('audit', () => {
  it('can be started again after a failure', async () => {
    backend.on('GET /audits/status/', () =>
      success(
        createAuditStatus({
          status: 'failed',
          error: { code: 'ALL_AGENTS_FAILED', message: 'All agents failed.' },
        }),
      ),
    )
    await uploadFiles()
    expect(await screen.findByText(/Minden AI ügynök hibával állt le/)).toBeVisible()

    backend.on('GET /audits/status/', () => success(createAuditStatus()))
    await user.click(screen.getByRole('button', { name: 'Újrapróbálás' }))
    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()
    expect(countCalls('POST /audits/start')).toBe(2)
    expect(countCalls('POST /documents/ingest')).toBe(1)
  })

  it('drops the session together with its report on a restart', async () => {
    await uploadFiles()
    await screen.findByRole('tab', { name: 'Megállapítások' })
    const isReportShown = (): boolean => screen.queryByRole('tab') !== null
    let wasReportShownAtDelete: boolean | null = null
    backend.on('DELETE /documents/', async () => {
      await Promise.resolve()
      wasReportShownAtDelete = isReportShown()
      return success({ session_id: 'x', deleted_documents: 5 })
    })

    await user.click(screen.getByRole('button', { name: 'Újrakezdés' }))

    await waitFor(() => expect(wasReportShownAtDelete).toBe(false))
    expect(backend.calls().filter((call) => call.startsWith('DELETE'))).toEqual([
      `DELETE /documents/${ingestedSessions(backend)[0]}`,
    ])
    expect(screen.getByText('Feltöltésre vár')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Dokumentum feltöltés' })).toBeVisible()
  })

  it('stops polling on a restart', async () => {
    backend.on('GET /audits/status/', () => success(createAuditStatus({ status: 'in_progress' })))
    await uploadFiles()
    await screen.findByRole('progressbar', { name: 'Analízis előrehaladása' })
    await user.click(screen.getByRole('button', { name: 'Újrakezdés' }))
    const pollCount = countCalls('GET /audits/status/')
    await new Promise((resolve) => setTimeout(resolve, 1800))
    expect(countCalls('GET /audits/status/')).toBe(pollCount)
  })
})

describe('summary', () => {
  function exposureTile(): HTMLElement {
    const tile = screen.getByText('Becsült NAV-kitettség').closest('article')
    if (tile === null) throw new Error('A statistic has to be an article.')
    return tile
  }

  it('shows the exposure that the backend estimated, not an amount from the findings', async () => {
    const descriptions = [
      '5.000.000 Ft eltérés van a licencdíjnál.',
      '120.000.000 Ft eltérés van a szolgáltatási díjnál.',
      '600.000.000 Ft eltérés van a kölcsönnél.',
      '50.000.000 HUF eltérés van a kamatnál.',
    ]
    const report = createReport({
      consistency_errors: descriptions.map((description, index) =>
        createConsistencyError({ error_id: `error-${index}`, description }),
      ),
    })
    backend.on('GET /audits/results/', () => success(report))
    await uploadFiles()
    await screen.findByRole('tab', { name: 'Megállapítások' })
    await openTab('Analízis')

    // Plain spaces: at a no-break space the browser would rather split a group of digits.
    await waitFor(() => expect(exposureTile().textContent).toContain('131 718 100 Ft'))
    expect(countCalls('GET /reports/enterprise/')).toBe(1)
  })

  it('keeps the results when the estimate cannot be loaded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    backend.on('GET /reports/enterprise/', () => failure(404, null))
    await uploadFiles()
    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()
    await openTab('Analízis')

    await waitFor(() => expect(exposureTile()).toHaveTextContent('Nincs adat'))
    expect(screen.getByText('Összes megállapítás').closest('article')).toHaveTextContent('3')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the results while the estimate is still on its way', async () => {
    backend.on('GET /reports/enterprise/', () => new Promise(() => undefined))
    await uploadFiles()
    expect(await screen.findByRole('tab', { name: 'Megállapítások' })).toBeVisible()
    await openTab('Analízis')
    expect(exposureTile()).toHaveTextContent('Betöltés…')
  })
})

describe('viewer', () => {
  beforeEach(async () => {
    await uploadFiles()
    await screen.findByRole('tab', { name: 'Megállapítások' })
  })

  it('opens the evidence of a finding from the session of the documents', async () => {
    const finding = screen.getByText(/A licencdíjnál 5\.000\.000 Ft eltérés van/).closest('article')
    if (finding === null) throw new Error('A finding has to be an article.')
    await user.click(within(finding).getByRole('button', { name: 'Mutasd meg hol van' }))

    const [sessionId] = ingestedSessions(backend)
    expect(await screen.findByTestId('pdf')).toHaveTextContent(
      `http://api.test/api/v1/documents/${sessionId}/file/HIG_Contracts_2024.pdf @ 6`,
    )
    expect(screen.getByText('Dokumentum-specifikus megállapítások')).toBeVisible()
  })

  it('opens a legal reference from the list of all findings', async () => {
    await user.click(screen.getByRole('button', { name: 'OECD_TPG_2022.para_1.51-1.106' }))
    expect(await screen.findByTestId('pdf')).toHaveTextContent(
      'http://api.test/api/v1/legal-sources/OECD_TPG_2022/file @ 47',
    )
    expect(screen.getByRole('tab', { name: 'Megállapítások' })).toBeVisible()
  })

  it('returns to the documents when it is closed', async () => {
    await user.click(screen.getByRole('button', { name: /^hig_master_file_2024\.pdf/ }))
    expect(await screen.findByText('Ehhez a dokumentumhoz nincs megállapítás.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'PDF nézet bezárása' }))
    expect(screen.getByText('Feldolgozva: 5/5')).toBeVisible()
  })
})
