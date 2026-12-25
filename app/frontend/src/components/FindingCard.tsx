import { ChevronDown, MapPin } from 'lucide-react'
import type { ReactNode } from 'react'
import { phantomDesign } from '../design-system/phantomDesign'
import {
  AGENT_LABELS,
  severityLabel,
  type BackendErrorLocation,
  type BackendFindingAttribution,
} from '../lib/backendAudit'
import {
  evidenceChunkToCitationTarget,
  formatEvidencePage,
  isDocumentEvidence,
  legalReferenceToCitationTarget,
} from '../lib/citations'
import { findingAgentId, findingFallbackQuote } from '../lib/findings'
import type { AnyFinding } from '../types/findings'
import type { CitationTarget } from '../types/viewer'
import EvidenceChip from './EvidenceChip'
import { ProgressBar, StatusPill } from './ui/DashboardPrimitives'

type CitationHandler = (target: CitationTarget) => void

const FINDING_GROUP_LABELS: Readonly<Record<AnyFinding['kind'], string>> = {
  consistency: 'Konzisztencia hibák',
  benchmark: 'Benchmark kockázatok',
  missing: 'Hiányzó elemek',
}

function collectLegalReferences(attribution: BackendFindingAttribution): string[] {
  const references = [attribution.rule_id, ...(attribution.legal_references ?? [])]
  return [...new Set(references.flatMap((reference) => reference?.trim() || []))]
}

function LegalReferenceBadge({
  reference,
  onCitationClick,
}: Readonly<{ reference: string; onCitationClick: CitationHandler }>): JSX.Element {
  const target = legalReferenceToCitationTarget(reference)
  if (target === null) {
    return <code className={phantomDesign.components.tag}>{reference}</code>
  }

  return (
    <button
      type="button"
      onClick={() => onCitationClick(target)}
      title={`Megnyitás: ${reference}`}
      className={[
        phantomDesign.components.tag,
        'text-left text-phantom-accent-text hover:bg-phantom-accent-soft hover:ring-phantom-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus',
      ].join(' ')}
    >
      {reference}
    </button>
  )
}

function FoldedDetails({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): JSX.Element {
  return (
    <details className="phantom-accordion text-xs">
      <summary className="inline-flex cursor-pointer select-none items-center gap-1 rounded-sm pr-1 text-phantom-subtle transition-colors duration-phantom-base hover:text-phantom-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-phantom-focus">
        <ChevronDown className="phantom-accordion-chevron h-3 w-3" />
        <span>{title}</span>
      </summary>
      {children}
    </details>
  )
}

function Attribution({
  attribution,
  isCrossDoc,
  onCitationClick,
}: Readonly<{
  attribution: BackendFindingAttribution
  isCrossDoc: boolean
  onCitationClick: CitationHandler
}>): JSX.Element {
  const confidencePercent = Math.round(attribution.confidence * 100)
  const legalReferences = collectLegalReferences(attribution)

  return (
    <div className="mt-2 space-y-2 border-t border-phantom-line pt-2 animate-phantom-fade-in-up">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-phantom-subtle">Hivatkozások:</span>
        {attribution.evidence_chunks.length === 0 && (
          <StatusPill tone="danger">⚠ Hiányzó bizonyíték (BE hiba)</StatusPill>
        )}
        {attribution.evidence_chunks.map((chunk, index) => (
          <span
            key={`${chunk.filename}-${chunk.page}-${chunk.chunk_index}-${index}`}
            style={{ animationDelay: `${index * 40}ms` }}
            className="inline-flex animate-phantom-scale-in"
          >
            <EvidenceChip
              chunk={chunk}
              isCrossDoc={isCrossDoc}
              onClick={() => onCitationClick(evidenceChunkToCitationTarget(chunk))}
            />
          </span>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ProgressBar
          value={confidencePercent}
          className="h-1 w-full bg-phantom-surface ring-1 ring-phantom-line sm:w-auto sm:flex-1"
        />
        <span className="shrink-0 whitespace-nowrap text-[11px] text-phantom-subtle">
          Megbízhatóság: {confidencePercent}%
        </span>
      </div>

      {attribution.reasoning && (
        <FoldedDetails title="Ügynök indoklás">
          <p className="mt-1 break-words italic leading-relaxed text-phantom-muted">
            {attribution.reasoning}
          </p>
        </FoldedDetails>
      )}

      {legalReferences.length > 0 && (
        <FoldedDetails title="Jogszabályi hivatkozások">
          <div className="mt-1 flex flex-wrap gap-1 p-0.5">
            {legalReferences.map((reference) => (
              <LegalReferenceBadge
                key={reference}
                reference={reference}
                onCitationClick={onCitationClick}
              />
            ))}
          </div>
        </FoldedDetails>
      )}
    </div>
  )
}

function formatLocation({ filename, line_numbers: lines }: BackendErrorLocation): string {
  return lines && lines.length > 0 ? `${filename} (${lines.join(', ')})` : filename
}

function FindingText({ entry }: Readonly<{ entry: AnyFinding }>): JSX.Element {
  if (entry.kind === 'consistency') {
    const { description, evidence, locations } = entry.finding
    return (
      <>
        <p className="mt-2 break-words text-sm leading-6 text-phantom-ink">{description}</p>
        {evidence && (
          <p className="mt-1 break-words text-xs italic text-phantom-muted">{evidence}</p>
        )}
        {locations.length > 0 && (
          <p className="mt-1 break-words text-xs text-phantom-subtle">
            {locations.map(formatLocation).join(' • ')}
          </p>
        )}
      </>
    )
  }

  if (entry.kind === 'benchmark') {
    const { metric, observed_value: value, benchmark_range: range, rationale } = entry.finding
    return (
      <>
        <p className="mt-2 break-words text-sm font-medium text-phantom-ink">{metric}</p>
        <p className="mt-1 break-words text-xs text-phantom-muted">
          Érték: {value} | Tartomány: {range[0]} – {range[1]}
        </p>
        <p className="mt-1 break-words text-xs text-phantom-ink">{rationale}</p>
      </>
    )
  }

  const { description, expected_in: expectedIn, required_by: requiredBy } = entry.finding
  return (
    <>
      <p className="mt-2 break-words text-sm leading-6 text-phantom-ink">{description}</p>
      <p className="break-words text-xs text-phantom-muted">
        Várható: {expectedIn} · Kötelező: {requiredBy}
      </p>
    </>
  )
}

interface FindingCardProps {
  readonly entry: AnyFinding
  readonly showAgentBadge?: boolean
  readonly onCitationClick: CitationHandler
}

export default function FindingCard({
  entry,
  showAgentBadge = false,
  onCitationClick,
}: FindingCardProps): JSX.Element {
  const { severity, attribution } = entry.finding
  const agentId = findingAgentId(entry)
  const isCrossDoc = agentId === 'cross_doc_consistency_agent'
  const isMultiDoc = isCrossDoc && entry.kind !== 'missing' && entry.finding.locations.length >= 2
  // Users look for the place in their own file first, not in the legal text.
  const chunks = attribution?.evidence_chunks ?? []
  const primaryChunk = chunks.find(isDocumentEvidence) ?? chunks[0]

  return (
    <article
      className={[
        'group min-w-0 overflow-hidden rounded-phantom-card border border-l-4 border-phantom-line bg-phantom-surface-muted p-3 transition-phantom duration-phantom-base animate-phantom-fade-in-up hover:border-phantom-line-strong hover:bg-phantom-surface',
        phantomDesign.severity[severity].edge,
      ].join(' ')}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          className={[
            'inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold uppercase',
            phantomDesign.severity[severity].surface,
            severity === 'critical' ? 'animate-phantom-pulse-soft' : '',
          ].join(' ')}
        >
          {severityLabel(severity)}
        </span>
        <StatusPill>{FINDING_GROUP_LABELS[entry.kind]}</StatusPill>
        {showAgentBadge && agentId && <StatusPill>{AGENT_LABELS[agentId]}</StatusPill>}
        {isMultiDoc && <StatusPill tone="accent">Több dokumentum közt</StatusPill>}
      </div>

      <FindingText entry={entry} />

      {primaryChunk && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() =>
              onCitationClick(
                evidenceChunkToCitationTarget(primaryChunk, findingFallbackQuote(entry)),
              )
            }
            className={[
              phantomDesign.components.buttonPrimary,
              'inline-flex items-center gap-1.5 rounded-phantom-control px-3 py-1.5 text-xs font-semibold transition-phantom duration-phantom-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus focus-visible:ring-offset-2 focus-visible:ring-offset-phantom-surface',
            ].join(' ')}
            title={`${primaryChunk.filename} · ${formatEvidencePage(primaryChunk.page)}`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Mutasd meg hol van</span>
          </button>
        </div>
      )}

      {attribution && (
        <Attribution
          attribution={attribution}
          isCrossDoc={isCrossDoc}
          onCitationClick={onCitationClick}
        />
      )}
    </article>
  )
}
