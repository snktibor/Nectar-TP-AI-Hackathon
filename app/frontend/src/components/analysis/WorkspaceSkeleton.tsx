const CHART_BAR_HEIGHTS = ['h-1/3', 'h-2/3', 'h-1/2', 'h-3/4', 'h-2/5', 'h-4/5']

/** Outline of the report while there are no documents to analyse. */
export default function WorkspaceSkeleton(): JSX.Element {
  return (
    <div className="space-y-4 rounded-phantom-card border border-phantom-line bg-phantom-surface-muted p-5 animate-pulse">
      <div className="flex items-center justify-between gap-3">
        <div className="h-5 w-2/5 rounded-md bg-phantom-line" />
        <div className="h-6 w-20 rounded-full bg-phantom-line" />
      </div>

      <div className="space-y-2">
        <div className="h-3 w-full rounded-md bg-phantom-line" />
        <div className="h-3 w-11/12 rounded-md bg-phantom-line" />
        <div className="h-3 w-3/4 rounded-md bg-phantom-line" />
      </div>

      <div className="grid grid-cols-3 gap-2 pt-2">
        <div className="h-16 rounded-md bg-phantom-line" />
        <div className="h-16 rounded-md bg-phantom-line" />
        <div className="h-16 rounded-md bg-phantom-line" />
      </div>

      <div className="flex h-40 items-end gap-2 rounded-md bg-phantom-surface p-3">
        {CHART_BAR_HEIGHTS.map((height) => (
          <div key={height} className={`${height} flex-1 rounded-md bg-phantom-line`} />
        ))}
      </div>

      <div className="space-y-2 pt-1">
        <div className="h-3 w-1/3 rounded-md bg-phantom-line" />
        <div className="h-3 w-2/3 rounded-md bg-phantom-line" />
      </div>

      <p className="sr-only">Az analízis eredménye a dokumentumok feltöltése után jelenik meg itt.</p>
    </div>
  )
}
