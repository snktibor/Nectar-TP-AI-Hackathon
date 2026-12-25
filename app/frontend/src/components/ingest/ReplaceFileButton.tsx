interface ReplaceFileButtonProps {
  readonly filename: string
  readonly onClick: () => void
}

export default function ReplaceFileButton({
  filename,
  onClick,
}: ReplaceFileButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 shrink-0 items-center justify-center rounded-phantom-control border border-phantom-danger-border bg-phantom-surface px-3 text-xs font-semibold text-phantom-danger-text transition-phantom duration-phantom-base hover:bg-phantom-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus"
      aria-label={`Fájl csere: ${filename}`}
    >
      Fájl csere
    </button>
  )
}
