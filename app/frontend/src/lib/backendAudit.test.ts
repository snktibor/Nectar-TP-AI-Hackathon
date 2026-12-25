import { describe, expect, it } from 'vitest'
import { formatDurationMs, formatStageLabel } from './backendAudit'

describe('formatStageLabel', () => {
  it.each([
    ['queued', 'Várakozás az indításra'],
    ['dispatching_agents', 'Ügynökök indítása'],
    ['agent:contract_agent:running', 'Szerződés ügynök: folyamatban'],
    ['agent:contract_agent:ok', 'Szerződés ügynök: kész'],
    ['agent:local_file_agent:timeout', 'Helyi fájl ügynök: időtúllépés'],
    ['agent:unknown_agent:ok', 'Analízis folyamatban'],
    ['a_new_stage', 'Analízis folyamatban'],
  ])('turns %s into "%s"', (stage, label) => {
    expect(formatStageLabel(stage)).toBe(label)
  })
})

describe('formatDurationMs', () => {
  it.each([
    ['2026-05-12T10:00:00.000Z', '2026-05-12T10:00:00.250Z', '250 ms'],
    ['2026-05-12T10:00:00Z', '2026-05-12T10:00:02.500Z', '2,5 s'],
    ['2026-05-12T10:00:05Z', '2026-05-12T10:00:00Z', '—'],
    ['not a date', '2026-05-12T10:00:00Z', '—'],
  ])('from %s to %s is %s', (startedAt, finishedAt, expected) => {
    expect(formatDurationMs(startedAt, finishedAt)).toBe(expected)
  })
})
