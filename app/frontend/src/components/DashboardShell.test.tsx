import { render, screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardShell, { type DashboardTab } from './DashboardShell'

const onTabChange = vi.fn<(tab: DashboardTab) => void>()

let user: UserEvent
let desktopQuery: EventTarget
beforeEach(() => {
  user = userEvent.setup()
  desktopQuery = new EventTarget()
  vi.stubGlobal('matchMedia', () => desktopQuery)
  onTabChange.mockClear()
  render(
    <DashboardShell
      activeTab="documents"
      onTabChange={onTabChange}
      leftPanel={<button type="button">Left panel</button>}
      rightPanel={null}
    />,
  )
})

function openButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Mobil menü megnyitása' })
}

async function openMenu(): Promise<HTMLElement> {
  await user.click(openButton())
  return screen.getByRole('dialog', { name: 'Oldal menü' })
}

describe('mobile menu', () => {
  it('keeps the focus inside and the page behind it in place', async () => {
    const dialog = await openMenu()
    expect(dialog).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden')

    const buttons = within(dialog).getAllByRole('button')
    expect(buttons).toHaveLength(4)
    for (const button of buttons) {
      await user.tab()
      expect(button).toHaveFocus()
    }
    await user.tab()
    expect(buttons[0]).toHaveFocus()
    await user.tab({ shift: true })
    expect(buttons[3]).toHaveFocus()
  })

  it('closes with Escape and returns the focus', async () => {
    await openMenu()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(openButton()).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })

  it('closes after a tab was chosen', async () => {
    const dialog = await openMenu()
    await user.click(within(dialog).getByRole('button', { name: 'Riport' }))
    expect(onTabChange).toHaveBeenCalledExactlyOnceWith('reports')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes when the window becomes wide enough for the sidebar', async () => {
    const dialog = await openMenu()
    expect(dialog).toBeInTheDocument()
    desktopQuery.dispatchEvent(new Event('change'))
    expect(await screen.findByRole('button', { name: 'Left panel' })).toBeVisible()
    expect(dialog).not.toBeInTheDocument()
  })
})
