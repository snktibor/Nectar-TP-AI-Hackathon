import { useCallback, useEffect, useState } from 'react'
import { phantomDesign } from '../../design-system/phantomDesign'
import type { BackendAuditReport } from '../../lib/backendAudit'
import { preload } from '../../lib/preload'
import type { IngestedDocument } from '../../types/api'
import { loadReportRenderer } from './loadReportRenderer'
import ReportGeneratorModal from './ReportGeneratorModal'

const CARD_LABEL_CLASS =
  'text-[11px] font-semibold uppercase tracking-[0.06em] text-phantom-subtle'

interface ReportsTabProps {
  readonly report: BackendAuditReport | null
  readonly documents: readonly IngestedDocument[]
}

export default function ReportsTab({ report, documents }: ReportsTabProps): JSX.Element {
  const [isGeneratorOpen, setIsGeneratorOpen] = useState(false)
  const closeGenerator = useCallback(() => setIsGeneratorOpen(false), [])
  const hasReport = report !== null

  useEffect(() => {
    if (hasReport) preload(loadReportRenderer)
  }, [hasReport])

  return (
    <section
      className={[
        phantomDesign.components.panel,
        'relative flex flex-col overflow-hidden',
      ].join(' ')}
    >
      <div className={phantomDesign.components.contentCardMuted}>
        <h2 className="text-lg font-semibold leading-7 text-phantom-ink">
          Hivatalos Transzferár Jelentés
        </h2>
        <p className="mt-2 text-sm leading-6 text-phantom-muted">
          Generáljon 20+ oldalas, enterprise minőségű, 8 fejezetes TP megfelelőségi jelentést
          vezetői összefoglalóval, kockázati hőtérképpel, pénzügyi kitettség-becsléssel és teljes
          remediációs ütemtervvel.
        </p>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <div className={phantomDesign.components.compactCard}>
            <p className={CARD_LABEL_CLASS}>Kimenet</p>
            <p className="mt-1 text-sm font-medium text-phantom-ink">
              Nyomtatható, Big4-szintű PDF
            </p>
          </div>
          <div className={phantomDesign.components.compactCard}>
            <p className={CARD_LABEL_CLASS}>Terjedelem</p>
            <p className="mt-1 text-sm font-medium text-phantom-ink">
              20-25 oldal (finding darabszámtól függően)
            </p>
          </div>
        </div>

        <div className={[phantomDesign.components.compactCard, 'mt-3'].join(' ')}>
          <p className={CARD_LABEL_CLASS}>Mit tartalmaz a jelentés</p>
          <ul className="mt-1.5 space-y-1 text-sm leading-5 text-phantom-muted">
            <li>
              • 00-08 fejezetes struktúra: címlap, tartalomjegyzék, executive summary, módszertan.
            </li>
            <li>
              • Kockázati mátrixok, NAV kitettségi számítás, részletes finding-oldalak (#1-től
              #N-ig).
            </li>
            <li>
              • 30/90/180 napos remediációs terv, jogi hivatkozásjegyzék és módszertani disclaimer.
            </li>
          </ul>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={!hasReport}
            onClick={() => setIsGeneratorOpen(true)}
            className={`${phantomDesign.components.buttonBase} ${phantomDesign.components.buttonPrimary} inline-flex items-center justify-center sm:w-auto sm:px-3 sm:text-xs`}
          >
            Jelentés Generálása
          </button>

          <p className="break-words text-[11px] text-phantom-subtle">
            Bizalmas — adózási információt tartalmaz.
          </p>
        </div>
      </div>

      {report !== null && isGeneratorOpen && (
        <ReportGeneratorModal report={report} documents={documents} onClose={closeGenerator} />
      )}
    </section>
  )
}
