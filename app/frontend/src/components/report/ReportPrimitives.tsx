import type { ReactNode } from 'react'
import { Page, Text, View } from '@react-pdf/renderer'
import { styles } from './reportStyles'

/** Start page of every section by its title. */
export type SectionPages = Map<string, number>

interface SectionProps {
  readonly title: string
  /** Receives the start page of the section while the pages are laid out. */
  readonly sectionPages: SectionPages
  readonly children: ReactNode
}

/** A section that starts on a new page and goes on for as many pages as its content needs. */
export function Section({ title, sectionPages, children }: SectionProps): JSX.Element {
  return (
    <Page size="A4" style={styles.page}>
      <View
        render={({ pageNumber }) => {
          if (!sectionPages.has(title)) sectionPages.set(title, pageNumber)
          return null
        }}
      />
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.rule} />
      {children}
      <Text
        fixed
        style={styles.footer}
        render={({ pageNumber, totalPages }) =>
          `Bizalmas - adózási és transzferár érzékeny információkat tartalmaz. | NECTAR TP | ${pageNumber}/${totalPages}`
        }
      />
    </Page>
  )
}

/**
 * The renderer calls a function again when all pages are laid out, so the table of contents
 * can print the start pages of the sections that come after it.
 */
type Cell = string | (() => string)

interface TableProps {
  readonly header: readonly string[]
  readonly rows: readonly (readonly Cell[])[]
  /** Relative column widths. */
  readonly weights: readonly number[]
}

function TableRow({
  cells,
  weights,
  isHeader = false,
}: Readonly<{ cells: readonly Cell[]; weights: readonly number[]; isHeader?: boolean }>): JSX.Element {
  return (
    <View wrap={false} style={isHeader ? [styles.tableRow, styles.tableHeader] : styles.tableRow}>
      {cells.map((cell, index) => {
        const style = [
          styles.tableCell,
          isHeader ? styles.tableHeaderCell : {},
          index === cells.length - 1 ? styles.tableCellLast : {},
          { flex: weights[index] },
        ]
        return typeof cell === 'string' ? (
          <Text key={index} style={[styles.tableCellStatic, ...style]}>
            {cell}
          </Text>
        ) : (
          <Text key={index} style={style} render={cell} />
        )
      })}
    </View>
  )
}

export function Table({ header, rows, weights }: TableProps): JSX.Element {
  return (
    <View style={styles.table}>
      <TableRow isHeader cells={header} weights={weights} />
      {rows.map((cells, index) => (
        <TableRow key={index} cells={cells} weights={weights} />
      ))}
    </View>
  )
}

interface Kpi {
  readonly label: string
  readonly value: string
  readonly color?: string
}

export function KpiGrid({ items }: Readonly<{ items: readonly Kpi[] }>): JSX.Element {
  return (
    <View style={styles.kpiGrid}>
      {items.map(({ label, value, color }) => (
        <View key={label} style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>{label}</Text>
          <Text style={color ? [styles.kpiValue, { color }] : styles.kpiValue}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

export function Note({ children }: Readonly<{ children: ReactNode }>): JSX.Element {
  return (
    <View style={styles.noteBox}>
      <Text style={styles.paragraph}>{children}</Text>
    </View>
  )
}

export function BulletList({ items }: Readonly<{ items: readonly string[] }>): JSX.Element {
  return (
    <View>
      {items.map((item) => (
        <Text key={item} style={styles.listItem}>
          • {item}
        </Text>
      ))}
    </View>
  )
}
