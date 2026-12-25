import { expect, test as base, type Page } from '@playwright/test'

/**
 * Collects everything that the browser reports as a problem, which includes violations of
 * the content security policy. The pattern matches the messages that a test causes on purpose.
 */
export function watchForProblems(page: Page, expectedMessages: RegExp | null = null): string[] {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('console', (message) => {
    const text = message.text()
    const isProblem = ['error', 'warning'].includes(message.type())
    if (isProblem && !expectedMessages?.test(text)) {
      problems.push(`console ${message.type()}: ${text}`)
    }
  })
  return problems
}

interface TestOptions {
  readonly expectedMessages: RegExp | null
}

/** Test whose page must not report any problem. */
export const test = base.extend<TestOptions>({
  expectedMessages: [null, { option: true }],
  page: async ({ page, expectedMessages }, use) => {
    const problems = watchForProblems(page, expectedMessages)
    await use(page)
    expect(problems).toEqual([])
  },
})

export { expect }
