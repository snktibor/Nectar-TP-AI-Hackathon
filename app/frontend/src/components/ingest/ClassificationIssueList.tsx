import type { ReactNode } from 'react'
import { phantomDesign } from '../../design-system/phantomDesign'
import {
  documentTypeLabel,
  formatConfidencePercent,
  MIN_ACCEPTED_CLASSIFICATION_CONFIDENCE,
} from '../../lib/documentDisplay'
import { requiredTypeLabel, type ClassificationIssue } from '../../lib/requiredDocuments'

const MIN_CONFIDENCE_PERCENT = Math.round(MIN_ACCEPTED_CLASSIFICATION_CONFIDENCE * 100)

function describeIssue(issue: ClassificationIssue): ReactNode {
  switch (issue.kind) {
    case 'missing_required':
      return (
        <>
          Hiányzó kötelező kategória: <strong>{requiredTypeLabel(issue.requiredType)}</strong>.
        </>
      )
    case 'file_failed':
      return (
        <>
          <strong>{issue.filename}</strong>: a fájl nem dolgozható fel, mert sérült, jelszóval védett
          vagy túl hosszú.
        </>
      )
    case 'file_misclassified':
      return (
        <>
          <strong>{issue.filename}</strong>: Detektált kategória{' '}
          <strong>{documentTypeLabel(issue.detectedType)}</strong>.
        </>
      )
    case 'file_generated_report':
      return (
        <>
          <strong>{issue.filename}</strong>: riportfájl, nem használható audit forrásdokumentumként.
          Cseréld kötelező dokumentumtípusra.
        </>
      )
    case 'file_low_confidence':
      return (
        <>
          <strong>{issue.filename}</strong>: alacsony osztályozási bizalom{' '}
          <strong>({formatConfidencePercent(issue.confidence)}%)</strong>, felismert típus:{' '}
          <strong>{requiredTypeLabel(issue.detectedType)}</strong>. Minimum{' '}
          <strong>{MIN_CONFIDENCE_PERCENT}%</strong> szükséges, kérlek cseréld a fájlt.
        </>
      )
    case 'file_duplicate_required':
      return (
        <>
          <strong>{issue.filename}</strong>: többszörös kategória{' '}
          <strong>{requiredTypeLabel(issue.detectedType)}</strong>. Cseréld egy hiányzó típusra:{' '}
          <strong>{issue.missingTypes.map(requiredTypeLabel).join(', ')}</strong>.
        </>
      )
  }
}

interface ClassificationIssueListProps {
  readonly issues: readonly ClassificationIssue[]
}

export default function ClassificationIssueList({
  issues,
}: ClassificationIssueListProps): JSX.Element {
  return (
    <div role="alert" className={phantomDesign.components.dangerCard}>
      <p className="text-sm font-semibold">
        A kötelező 5 kategória osztályozása nem sikerült teljesen.
      </p>
      <ul className="mt-2 list-disc space-y-1 break-words pl-5 text-xs">
        {issues.map((issue, index) => (
          <li key={index}>{describeIssue(issue)}</li>
        ))}
      </ul>
    </div>
  )
}
