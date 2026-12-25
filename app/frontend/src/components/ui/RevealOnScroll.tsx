import { useEffect, useRef, useState, type ReactNode } from 'react'

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: '0px 0px -6% 0px',
  threshold: 0.05,
}

interface RevealOnScrollProps {
  readonly children: ReactNode
  readonly className?: string
  readonly delayMs?: number
}

/** Fades its content in when it first scrolls into view. */
export default function RevealOnScroll({
  children,
  className = '',
  delayMs = 0,
}: RevealOnScrollProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [isRevealed, setIsRevealed] = useState(false)

  useEffect(() => {
    if (ref.current === null) return undefined

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsRevealed(true)
        observer.disconnect()
      }
    }, OBSERVER_OPTIONS)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      className={className}
      style={{
        transition: 'opacity 380ms, transform 380ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        transitionDelay: isRevealed ? `${delayMs}ms` : '0ms',
        opacity: isRevealed ? 1 : 0,
        transform: isRevealed ? 'none' : 'translate3d(0, 10px, 0)',
      }}
    >
      {children}
    </div>
  )
}
