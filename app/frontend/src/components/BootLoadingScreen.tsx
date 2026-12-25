import { useEffect, useState, type CSSProperties } from 'react'

const MIN_PEACH_COUNT = 44
const MAX_PEACH_COUNT = 62
const PEACH_ICON_SRC = '/peach.webp'

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

/** Random place, size and timing of the decorative peaches, as custom properties for index.css. */
function createPeachStyles(durationMs: number): CSSProperties[] {
  const count = Math.round(randomBetween(MIN_PEACH_COUNT, MAX_PEACH_COUNT))
  const maxDelayMs = Math.max(120, durationMs - 680)
  return Array.from({ length: count }, () => ({
    ['--spawn-x' as string]: `${randomBetween(3, 97).toFixed(2)}%`,
    ['--spawn-y' as string]: `${randomBetween(4, 96).toFixed(2)}%`,
    ['--float-delay' as string]: `${randomBetween(0, maxDelayMs).toFixed(0)}ms`,
    ['--float-duration' as string]: `${randomBetween(420, 1340).toFixed(0)}ms`,
    ['--float-size' as string]: `${randomBetween(14, 44).toFixed(0)}px`,
    ['--float-rotate' as string]: `${randomBetween(-28, 28).toFixed(0)}deg`,
  }))
}

interface BootLoadingScreenProps {
  readonly durationMs: number
  readonly onComplete: () => void
}

export default function BootLoadingScreen({
  durationMs,
  onComplete,
}: BootLoadingScreenProps): JSX.Element {
  const [peachStyles] = useState(() => createPeachStyles(durationMs))

  useEffect(() => {
    const timeoutId = setTimeout(onComplete, durationMs)
    return () => clearTimeout(timeoutId)
  }, [durationMs, onComplete])

  return (
    <div
      className="nectar-intro-overlay"
      style={{ ['--nectar-intro-duration' as string]: `${durationMs}ms` }}
      role="status"
    >
      <div className="nectar-intro-floating-layer" aria-hidden="true">
        {peachStyles.map((style, index) => (
          <img
            key={index}
            className="nectar-intro-floating-peach"
            style={style}
            src={PEACH_ICON_SRC}
            alt=""
          />
        ))}
      </div>

      <div className="nectar-intro-center">
        <div className="nectar-intro-title-wrap">
          <p className="nectar-intro-title">
            <span className="nectar-intro-title-accent">NECTAR</span>
            <span className="nectar-intro-title-main">TP</span>
          </p>

          <div className="nectar-intro-progress" aria-hidden="true">
            <span className="nectar-intro-progress-fill" />
          </div>
        </div>
      </div>
    </div>
  )
}
