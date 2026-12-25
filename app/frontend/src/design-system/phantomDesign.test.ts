import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import { describe, expect, it } from 'vitest'

const SOURCE_FOLDER = 'src'

async function buildStyles(): Promise<string> {
  const path = join(SOURCE_FOLDER, 'index.css')
  const { css } = await postcss([tailwindcss('tailwind.config.js')]).process(readFileSync(path, 'utf8'), {
    from: path,
  })
  return css
}

/** Every class of the design system that the source code uses, without variants such as "hover:". */
function findPhantomClasses(): string[] {
  const files = readdirSync(SOURCE_FOLDER, { recursive: true, encoding: 'utf8' }).filter(
    (file) => /\.tsx?$/.test(file) && !file.includes('.test.'),
  )
  const classes = files.flatMap((file) =>
    [...readFileSync(join(SOURCE_FOLDER, file), 'utf8').matchAll(/[\w-]*phantom-[\w-]+(?:\/\d+)?/g)].map(
      ([className]) => className,
    ),
  )
  return [...new Set(classes)]
}

describe('phantom classes', () => {
  // A class with an unknown token or an opacity that a token cannot take has no effect at all.
  it('all exist in the generated styles', async () => {
    const css = await buildStyles()
    const classes = findPhantomClasses()
    const missing = classes.filter(
      (className) => !css.includes(className.replace('/', '\\/')),
    )
    expect(classes).toContain('bg-phantom-accent-soft/15')
    expect(missing).toEqual([])
  })
})
