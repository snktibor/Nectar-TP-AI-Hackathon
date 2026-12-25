import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import ClassificationIssueList from './ClassificationIssueList'

it('explains every kind of issue without raw backend ids', () => {
  render(
    <ClassificationIssueList
      issues={[
        { kind: 'file_failed', slot: 0, filename: 'a.pdf' },
        { kind: 'file_generated_report', slot: 1, filename: 'b.pdf' },
        { kind: 'file_misclassified', slot: 2, filename: 'c.pdf', detectedType: 'other' },
        {
          kind: 'file_low_confidence',
          slot: 3,
          filename: 'd.pdf',
          detectedType: 'invoice',
          confidence: 0.75,
        },
        { kind: 'missing_required', requiredType: 'local_file' },
        {
          kind: 'file_duplicate_required',
          slot: 4,
          filename: 'e.pdf',
          detectedType: 'contract',
          missingTypes: ['local_file', 'benchmark_study'],
        },
      ]}
    />,
  )

  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'a.pdf: a fájl nem dolgozható fel, mert sérült, jelszóval védett vagy túl hosszú.',
    'b.pdf: riportfájl, nem használható audit forrásdokumentumként. Cseréld kötelező dokumentumtípusra.',
    'c.pdf: Detektált kategória Egyéb dokumentum.',
    'd.pdf: alacsony osztályozási bizalom (75%), felismert típus: Invoice. Minimum 80% szükséges, kérlek cseréld a fájlt.',
    'Hiányzó kötelező kategória: Local File.',
    'e.pdf: többszörös kategória Contract. Cseréld egy hiányzó típusra: Local File, Benchmark Study.',
  ])
})
