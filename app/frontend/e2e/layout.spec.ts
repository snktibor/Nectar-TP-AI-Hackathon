import { expectToBeAccessible, expectToFitNarrowScreen, menuButton } from './support/app'
import { expect, test } from './support/test'

test('the empty workspace is accessible and fits a narrow screen', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveCount(0)
  for (const name of ['Analízis', 'Riport', 'Dokumentumok']) {
    await menuButton(page, name).click()
    await expectToBeAccessible(page)
    await expectToFitNarrowScreen(page)
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('the menu is a drawer over the locked page', async ({ page }) => {
    await page.goto('/')
    const openButton = page.getByRole('button', { name: 'Mobil menü megnyitása' })
    const drawer = page.getByRole('dialog', { name: 'Oldal menü' })

    await openButton.click()
    await expect(drawer).toBeInViewport({ ratio: 1 })
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
    await expectToBeAccessible(page)
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(openButton).toBeFocused()
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')

    await openButton.click()
    // Right of the drawer is the dark area that covers the page.
    await page.mouse.click(360, 400)
    await expect(drawer).toHaveCount(0)

    await openButton.click()
    await drawer.getByRole('button', { name: 'Riport' }).click()
    await expect(drawer).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Hivatalos Transzferár Jelentés' })).toBeVisible()
  })
})
