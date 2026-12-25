import { useCallback, useMemo, useState } from 'react'
import AnalysisReadyView from './components/AnalysisReadyView'
import AnalysisWorkspace from './components/AnalysisWorkspace'
import BootLoadingScreen from './components/BootLoadingScreen'
import DashboardShell, { type DashboardTab } from './components/DashboardShell'
import DocumentIngestor from './components/DocumentIngestor'
import DocumentViewer from './components/DocumentViewer'
import FilteredFindingsPanel from './components/FilteredFindingsPanel'
import ReportsTab from './components/report/ReportsTab'
import { preloadPdfViewer } from './components/viewer/loadPdfViewer'
import { phantomDesign } from './design-system/phantomDesign'
import { useAuditRun, type AuditRun } from './hooks/useAuditRun'
import { useDocumentIngest } from './hooks/useDocumentIngest'
import type { WorkspacePhase } from './lib/backendAudit'
import { remainingIntroDurationMs } from './lib/bootIntro'
import { documentPreviewTarget } from './lib/citations'
import { isSameFilename } from './lib/filenames'
import { countFindingsByFilename } from './lib/findingFilters'
import { isReadyForAudit } from './lib/requiredDocuments'
import type { IngestedDocument } from './types/api'
import type { CitationTarget } from './types/viewer'

function toWorkspacePhase(
  auditPhase: AuditRun['phase'],
  documents: readonly IngestedDocument[],
): WorkspacePhase {
  if (auditPhase !== 'idle') return auditPhase
  if (documents.length === 0) return 'empty'
  return isReadyForAudit(documents) ? 'ready' : 'blocked'
}

export default function App(): JSX.Element {
  const [introDurationMs, setIntroDurationMs] = useState(remainingIntroDurationMs)
  const [activeTab, setActiveTab] = useState<DashboardTab>('documents')
  /** What the viewer shows on the documents tab, null when it is closed. */
  const [viewerTarget, setViewerTarget] = useState<CitationTarget | null>(null)
  /** Document whose findings are listed. It stays when a legal source is opened over it. */
  const [selectedFilename, setSelectedFilename] = useState<string | null>(null)

  const audit = useAuditRun()
  const ingest = useDocumentIngest({
    onIngested: (documents, sessionId) => {
      closeViewer()
      preloadPdfViewer()
      if (isReadyForAudit(documents)) audit.start(sessionId)
      else audit.reset()
    },
    onReset: () => {
      closeViewer()
      audit.reset()
    },
  })
  const { documents, sessionId } = ingest

  const findingCounts = useMemo(
    () => audit.report && countFindingsByFilename(audit.report, documents),
    [audit.report, documents],
  )
  const finishIntro = useCallback(() => setIntroDurationMs(0), [])

  function closeViewer(): void {
    setViewerTarget(null)
    setSelectedFilename(null)
  }

  function openCitation(target: CitationTarget): void {
    setActiveTab('documents')
    if (target.sourceKind === 'legal') {
      setViewerTarget(target)
      return
    }

    // Findings may name a file with a path or in another letter case than the upload.
    const document = documents.find(({ filename }) => isSameFilename(filename, target.filename))
    const filename = document?.filename ?? target.filename
    setViewerTarget({ ...target, filename })
    setSelectedFilename(filename)
  }

  function renderLeftPanel(): JSX.Element {
    if (activeTab === 'analysis') {
      return (
        <AnalysisReadyView
          report={audit.report}
          exposure={audit.exposure}
          successfulDocumentCount={documents.filter(({ status }) => status === 'success').length}
        />
      )
    }
    if (activeTab === 'reports') return <ReportsTab report={audit.report} documents={documents} />
    if (viewerTarget !== null) {
      return (
        <DocumentViewer
          key={`${viewerTarget.sourceKind}:${viewerTarget.filename}`}
          citation={viewerTarget}
          sessionId={sessionId}
          onClose={closeViewer}
        />
      )
    }
    return (
      <DocumentIngestor
        ingest={ingest}
        findingCounts={findingCounts}
        onOpenDocument={(filename) => openCitation(documentPreviewTarget(filename))}
      />
    )
  }

  return (
    <div className={[phantomDesign.layout.page, 'h-screen'].join(' ')}>
      <main className="h-full w-full">
        <h1 className="sr-only">Nectar TP – Transfer Pricing Audit</h1>
        <DashboardShell
          activeTab={activeTab}
          onTabChange={setActiveTab}
          leftPanel={renderLeftPanel()}
          rightPanel={
            activeTab === 'documents' && selectedFilename !== null ? (
              <FilteredFindingsPanel
                filename={selectedFilename}
                documents={documents}
                report={audit.report}
                onCitationClick={openCitation}
              />
            ) : (
              <AnalysisWorkspace
                phase={toWorkspacePhase(audit.phase, documents)}
                audit={audit}
                onCitationClick={openCitation}
                onStartAudit={() => {
                  if (sessionId !== null) audit.start(sessionId)
                }}
                onDismissError={audit.reset}
              />
            )
          }
        />
      </main>
      {introDurationMs > 0 && (
        <BootLoadingScreen durationMs={introDurationMs} onComplete={finishIntro} />
      )}
    </div>
  )
}
