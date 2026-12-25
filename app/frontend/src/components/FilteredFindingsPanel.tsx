import { CheckCircle2, FileSearch } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import type { BackendAuditReport } from '../lib/backendAudit'
import { findingsForDocument } from '../lib/findingFilters'
import { findingKey } from '../lib/findings'
import type { IngestedDocument } from '../types/api'
import type { CitationTarget } from '../types/viewer'
import FindingCard from './FindingCard'
import { StatusPill } from './ui/DashboardPrimitives'
import RevealOnScroll from './ui/RevealOnScroll'

interface FilteredFindingsPanelProps {
  readonly filename: string
  readonly documents: readonly IngestedDocument[]
  readonly report: BackendAuditReport | null
  readonly onCitationClick: (target: CitationTarget) => void
}

/** Findings that belong to the document shown in the viewer. */
export default function FilteredFindingsPanel({
  filename,
  documents,
  report,
  onCitationClick,
}: FilteredFindingsPanelProps): JSX.Element {
  const findings = report === null ? [] : findingsForDocument(report, filename, documents)

  return (
    <section className={[phantomDesign.components.panel, 'flex min-h-0 flex-col'].join(' ')}>
      <div className={phantomDesign.components.panelHeaderBar}>
        <div className="min-w-0" key={filename}>
          <p
            className="break-all text-sm font-semibold text-phantom-ink animate-phantom-fade-in-up"
            title={filename}
          >
            {filename}
          </p>
          <p className="text-xs text-phantom-muted">Dokumentum-specifikus megállapítások</p>
        </div>
        <StatusPill tone="accent">{findings.length}</StatusPill>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" key={filename}>
        {report === null && (
          <div className="flex flex-col items-center gap-2 rounded-phantom-card border border-dashed border-phantom-line bg-phantom-surface-muted p-6 text-center animate-phantom-fade-in">
            <FileSearch className="h-6 w-6 text-phantom-subtle animate-phantom-pulse-soft" />
            <p className="text-sm font-medium text-phantom-ink">Még nincs kész analízis</p>
            <p className="text-xs text-phantom-muted">
              A megállapítások az analízis befejezése után jelennek meg itt.
            </p>
          </div>
        )}

        {report !== null && findings.length === 0 && (
          <div className="flex items-center gap-2 rounded-phantom-control border border-phantom-success-border bg-phantom-success-soft p-3 text-phantom-success-text animate-phantom-fade-in-up">
            <CheckCircle2 className="h-4 w-4 shrink-0 animate-phantom-bounce-in" />
            <p className="text-sm">Ehhez a dokumentumhoz nincs megállapítás.</p>
          </div>
        )}

        <div className="space-y-2">
          {findings.map((entry, index) => (
            <RevealOnScroll key={findingKey(entry)} delayMs={Math.min(index, 6) * 60}>
              <FindingCard entry={entry} showAgentBadge onCitationClick={onCitationClick} />
            </RevealOnScroll>
          ))}
        </div>
      </div>
    </section>
  )
}
