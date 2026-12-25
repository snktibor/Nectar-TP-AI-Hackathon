import { Cpu, DatabaseZap, SearchCheck, Wrench } from 'lucide-react'
import {
  AGENT_LABELS,
  formatTokenCount,
  type BackendAgentRunResult,
} from '../../lib/backendAudit'
import { EmptyPanel, MetricCard } from '../ui/DashboardPrimitives'

type RunCounter = (run: BackendAgentRunResult) => number

const countAllTokens: RunCounter = (run) =>
  run.input_tokens + run.output_tokens + run.cache_read_tokens + run.cache_creation_tokens

const TOKEN_COLUMNS: readonly { readonly header: string; readonly count: RunCounter }[] = [
  { header: 'Bemenet', count: (run) => run.input_tokens },
  { header: 'Kimenet', count: (run) => run.output_tokens },
  { header: 'Cache olv.', count: (run) => run.cache_read_tokens },
  { header: 'Cache lét.', count: (run) => run.cache_creation_tokens },
  { header: 'Összes', count: countAllTokens },
]

const METRICS = [
  { icon: Cpu, label: 'Bemenet (token)', count: (run) => run.input_tokens },
  { icon: Cpu, label: 'Kimenet (token)', count: (run) => run.output_tokens },
  { icon: DatabaseZap, label: 'Cache olvasás', count: (run) => run.cache_read_tokens },
  { icon: Wrench, label: 'Eszközhívások', count: (run) => run.tool_calls },
] satisfies { icon: typeof Cpu; label: string; count: RunCounter }[]

interface TelemetryViewProps {
  readonly runs: readonly BackendAgentRunResult[]
}

export default function TelemetryView({ runs }: TelemetryViewProps): JSX.Element {
  if (runs.length === 0) {
    return (
      <EmptyPanel
        icon={SearchCheck}
        title="Nincs adat"
        description="Token felhasználási adatok nem elérhetők."
      />
    )
  }

  const formatTotal = (count: RunCounter): string =>
    formatTokenCount(runs.reduce((total, run) => total + count(run), 0))

  return (
    <div className="space-y-4 animate-phantom-fade-in">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(max(12.5rem,40%),1fr))] gap-2">
        {METRICS.map(({ icon, label, count }, index) => (
          <MetricCard
            key={label}
            icon={icon}
            label={label}
            value={formatTotal(count)}
            delayMs={index * 70}
          />
        ))}
      </div>

      <section
        className="min-w-0 overflow-hidden rounded-phantom-card border border-phantom-line bg-phantom-surface p-4 animate-phantom-fade-in-up"
        style={{ animationDelay: '320ms' }}
      >
        <h3
          id="token-usage-title"
          className="mb-3 break-words text-xs font-semibold uppercase tracking-[0.06em] text-phantom-subtle"
        >
          Token felhasználás ügynökönként
        </h3>
        {/* Focusable, so that the wide table can be scrolled with the keyboard as well. */}
        <div
          role="region"
          aria-labelledby="token-usage-title"
          tabIndex={0}
          className="overflow-x-auto rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus"
        >
          <table className="w-full min-w-[560px] text-right text-xs tabular-nums text-phantom-ink">
            <thead>
              <tr className="border-b border-phantom-line text-phantom-subtle">
                <th className="pb-2 pr-3 text-left font-medium">Ügynök</th>
                {TOKEN_COLUMNS.map(({ header }) => (
                  <th key={header} className="pb-2 pr-3 font-medium last:pr-0">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-phantom-line">
              {runs.map((run) => (
                <tr
                  key={run.agent_id}
                  className="transition-colors duration-phantom-base hover:bg-phantom-accent-soft/40"
                >
                  <td className="break-words py-2 pr-3 text-left">{AGENT_LABELS[run.agent_id]}</td>
                  {TOKEN_COLUMNS.map(({ header, count }) => (
                    <td key={header} className="py-2 pr-3 last:pr-0 last:font-semibold">
                      {formatTokenCount(count(run))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-phantom-line font-semibold">
                <td className="pr-3 pt-2 text-left">Összesen</td>
                {TOKEN_COLUMNS.map(({ header, count }) => (
                  <td key={header} className="pr-3 pt-2 last:pr-0">
                    {formatTotal(count)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  )
}
