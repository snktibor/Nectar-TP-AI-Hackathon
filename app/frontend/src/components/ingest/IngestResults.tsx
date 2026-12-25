import { RotateCcw } from 'lucide-react'
import { phantomDesign } from '../../design-system/phantomDesign'
import type { ClassificationIssue } from '../../lib/requiredDocuments'
import type { IngestedDocument } from '../../types/api'
import { StatusPill } from '../ui/DashboardPrimitives'
import RevealOnScroll from '../ui/RevealOnScroll'
import ClassificationIssueList from './ClassificationIssueList'
import IngestedDocumentCard from './IngestedDocumentCard'

interface IngestResultsProps {
  readonly documents: readonly IngestedDocument[]
  readonly issues: readonly ClassificationIssue[]
  readonly replaceableSlots: readonly number[]
  /** Null while there is no audit report. */
  readonly findingCounts: Readonly<Record<string, number>> | null
  readonly onReplace: (slot: number) => void
  readonly onOpenDocument: (filename: string) => void
  readonly onRestart: () => void
}

export default function IngestResults({
  documents,
  issues,
  replaceableSlots,
  findingCounts,
  onReplace,
  onOpenDocument,
  onRestart,
}: IngestResultsProps): JSX.Element {
  const hasIssues = issues.length > 0
  const successfulCount = documents.filter((document) => document.status === 'success').length

  return (
    <div className="space-y-5 animate-phantom-fade-in-up">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-phantom-card border border-phantom-line bg-phantom-surface px-4 py-3.5 animate-phantom-fade-in-down max-[359px]:px-3 max-[359px]:py-3">
        <p className="text-sm font-semibold text-phantom-success-text">
          Feldolgozva: {successfulCount}/{documents.length}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:justify-end">
          {!hasIssues && (
            <button
              type="button"
              onClick={onRestart}
              className={`${phantomDesign.components.buttonQuiet} h-7 gap-1 px-2.5 max-[359px]:h-6 max-[359px]:px-2 max-[359px]:text-[11px]`}
              title="Feltöltési folyamat újrakezdése"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Újrakezdés</span>
            </button>
          )}
          <StatusPill tone={hasIssues ? 'danger' : 'success'}>
            {hasIssues ? 'Kategória hiba' : 'Kategóriák rendben'}
          </StatusPill>
        </div>
      </div>

      {hasIssues && <ClassificationIssueList issues={issues} />}

      <div className="space-y-3">
        {documents.map((document, slot) => (
          <RevealOnScroll key={document.document_id} delayMs={slot * 60}>
            <IngestedDocumentCard
              document={document}
              findingCount={findingCounts?.[document.filename]}
              onReplace={replaceableSlots.includes(slot) ? () => onReplace(slot) : undefined}
              onOpen={() => onOpenDocument(document.filename)}
            />
          </RevealOnScroll>
        ))}
      </div>
    </div>
  )
}
