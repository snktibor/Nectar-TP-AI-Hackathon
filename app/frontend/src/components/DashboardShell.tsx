import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { FileText, LayoutDashboard, Menu, X, type LucideIcon } from 'lucide-react'
import { phantomDesign } from '../design-system/phantomDesign'
import { useModalDialog } from '../hooks/useModalDialog'

export type DashboardTab = 'documents' | 'analysis' | 'reports'

const NAV_ITEMS: readonly { icon: LucideIcon; label: string; tab: DashboardTab }[] = [
  { icon: FileText, label: 'Dokumentumok', tab: 'documents' },
  { icon: LayoutDashboard, label: 'Analízis', tab: 'analysis' },
  { icon: LayoutDashboard, label: 'Riport', tab: 'reports' },
]

/** From this width the sidebar replaces the drawer, same as the lg breakpoint of Tailwind. */
const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)'

function BrandName({ className }: Readonly<{ className: string }>): JSX.Element {
  return (
    <p
      translate="no"
      className={`break-words font-semibold uppercase text-phantom-ink ${className}`}
    >
      <span className="text-phantom-accent">Nectar</span> TP
    </p>
  )
}

interface NavButtonProps {
  readonly icon: LucideIcon
  readonly label: string
  readonly isActive: boolean
  readonly onClick: () => void
}

function NavButton({ icon: Icon, label, isActive, onClick }: NavButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isActive ? 'page' : undefined}
      className={[
        'group flex h-10 w-full min-w-0 items-center gap-2 overflow-hidden rounded-phantom-control border px-3 text-left transition-phantom duration-phantom-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phantom-focus max-[359px]:h-9 max-[359px]:px-2.5',
        isActive
          ? 'border-phantom-accent/25 bg-phantom-accent-soft text-phantom-accent-text'
          : 'border-phantom-line bg-phantom-surface text-phantom-muted hover:border-phantom-accent/30 hover:bg-phantom-accent-soft/35 hover:text-phantom-accent-text',
      ].join(' ')}
    >
      <Icon
        className={[
          'h-4 w-4 shrink-0 transition-colors duration-phantom-base',
          isActive ? 'text-phantom-accent' : 'text-phantom-subtle group-hover:text-phantom-accent',
        ].join(' ')}
      />
      <span className="break-words text-sm font-medium leading-5 max-[359px]:text-[13px]">
        {label}
      </span>
      {isActive && (
        <span
          aria-hidden="true"
          className="ml-auto mr-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-phantom-accent animate-phantom-pulse-dot"
        />
      )}
    </button>
  )
}

interface NavigationProps {
  readonly activeTab: DashboardTab
  readonly onTabChange: (tab: DashboardTab) => void
}

function Sidebar({ activeTab, onTabChange }: NavigationProps): JSX.Element {
  return (
    <aside className="hidden flex-col border-r border-phantom-line bg-phantom-surface-muted p-4 animate-phantom-fade-in lg:flex lg:min-h-screen">
      <div className="space-y-6 px-1 py-1">
        <div className="pl-1 pt-1 animate-phantom-fade-in-down" style={{ animationDelay: '20ms' }}>
          <BrandName className="cursor-default text-base tracking-[0.08em] xl:text-[17px]" />
        </div>

        <nav aria-label="Oldal menü" className="relative pl-3 pt-2">
          <div className="pointer-events-none absolute bottom-1 left-0 top-1 w-px bg-phantom-line" />

          <div className="space-y-1.5">
            {NAV_ITEMS.map(({ icon, label, tab }, index) => (
              <div
                key={tab}
                style={{ animationDelay: `${80 + index * 70}ms` }}
                className="animate-phantom-slide-in-right"
              >
                <NavButton
                  icon={icon}
                  label={label}
                  isActive={activeTab === tab}
                  onClick={() => onTabChange(tab)}
                />
              </div>
            ))}
          </div>
        </nav>
      </div>
    </aside>
  )
}

/** Keeps the page behind an overlay in place while the calling component is mounted. */
function useScrollLock(): void {
  useEffect(() => {
    const elements = [document.body, document.documentElement]
    const previousValues = elements.map((element) => element.style.overflow)
    elements.forEach((element) => {
      element.style.overflow = 'hidden'
    })
    return () => {
      elements.forEach((element, index) => {
        element.style.overflow = previousValues[index]
      })
    }
  }, [])
}

interface MobileMenuDrawerProps extends NavigationProps {
  readonly onClose: () => void
}

function MobileMenuDrawer({ activeTab, onTabChange, onClose }: MobileMenuDrawerProps): JSX.Element {
  const dialogRef = useModalDialog<HTMLDivElement>(onClose)
  useScrollLock()

  useEffect(() => {
    const desktopQuery = globalThis.matchMedia(DESKTOP_MEDIA_QUERY)
    desktopQuery.addEventListener('change', onClose)
    return () => desktopQuery.removeEventListener('change', onClose)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-40 h-dvh overflow-hidden lg:hidden">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Mobil menü bezárása"
        className="absolute inset-0 bg-phantom-ink/45 backdrop-blur-sm"
        onClick={onClose}
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Oldal menü"
        tabIndex={-1}
        className="absolute bottom-0 left-0 top-0 flex h-dvh w-[min(18rem,calc(100vw-2rem))] flex-col overflow-hidden border-r border-phantom-line bg-phantom-surface animate-phantom-slide-in-right focus:outline-none xs:w-[min(19rem,calc(100vw-2.5rem))]"
      >
        <div className="flex min-h-[4.25rem] items-center justify-between gap-3 border-b border-phantom-line px-4 py-4 xs:px-5">
          <BrandName className="text-base tracking-[0.06em] xs:text-lg" />
          <button
            type="button"
            aria-label="Mobil menü bezárása"
            onClick={onClose}
            className={`${phantomDesign.components.buttonQuiet} h-10 w-10`}
          >
            <X className="h-[1.125rem] w-[1.125rem]" />
          </button>
        </div>

        <nav
          aria-label="Mobil oldal menü"
          className="phantom-scrollbar-invisible min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3 pt-5 xs:px-4 xs:pb-4 xs:pt-6"
        >
          {NAV_ITEMS.map(({ icon, label, tab }) => (
            <NavButton
              key={tab}
              icon={icon}
              label={label}
              isActive={activeTab === tab}
              onClick={() => {
                onTabChange(tab)
                onClose()
              }}
            />
          ))}
        </nav>
      </div>
    </div>
  )
}

interface MobileHeaderProps {
  readonly isMenuOpen: boolean
  readonly onOpenMenu: () => void
}

function MobileHeader({ isMenuOpen, onOpenMenu }: MobileHeaderProps): JSX.Element {
  return (
    <header className="flex h-[3.25rem] shrink-0 items-center justify-between gap-3 border-b border-phantom-line bg-phantom-surface px-2.5 xs:h-14 xs:px-3 lg:hidden">
      <BrandName className="text-sm tracking-[0.06em] xs:text-base" />
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isMenuOpen}
        aria-label="Mobil menü megnyitása"
        onClick={onOpenMenu}
        className={`${phantomDesign.components.buttonQuiet} h-9 w-9 xs:h-10 xs:w-10`}
      >
        <Menu className="h-5 w-5 text-phantom-ink" />
      </button>
    </header>
  )
}

interface DashboardShellProps extends NavigationProps {
  readonly leftPanel: ReactNode
  readonly rightPanel: ReactNode
}

export default function DashboardShell({
  activeTab,
  onTabChange,
  leftPanel,
  rightPanel,
}: DashboardShellProps): JSX.Element {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const closeMenu = useCallback(() => setIsMenuOpen(false), [])
  const panelClassName =
    'phantom-scrollbar-invisible min-h-[calc(100svh-5rem)] min-w-0 overflow-x-hidden overflow-y-auto lg:min-h-0'

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-phantom-canvas lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <MobileHeader isMenuOpen={isMenuOpen} onOpenMenu={() => setIsMenuOpen(true)} />
      {isMenuOpen && (
        <MobileMenuDrawer activeTab={activeTab} onTabChange={onTabChange} onClose={closeMenu} />
      )}
      <Sidebar activeTab={activeTab} onTabChange={onTabChange} />

      <div
        className={[
          phantomDesign.layout.container,
          'grid min-h-0 min-w-0 flex-1 gap-3 overflow-x-hidden overflow-y-auto lg:h-full lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:overflow-hidden',
        ].join(' ')}
      >
        <div className={panelClassName}>{leftPanel}</div>
        <div className={panelClassName}>{rightPanel}</div>
      </div>
    </div>
  )
}
