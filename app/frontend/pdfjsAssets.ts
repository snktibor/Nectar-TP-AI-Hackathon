import { cp, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const PACKAGE_FOLDER = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))
const ASSET_FOLDERS = ['cmaps', 'standard_fonts', 'wasm']

/**
 * Puts the files that pdf.js loads only for some documents next to the built app. The folder
 * carries the version of the library, so its files never change. `PdfViewer.tsx` has its address.
 */
export function pdfjsAssetsPlugin(): Plugin {
  return {
    name: 'pdfjs-assets',
    apply: 'build',
    async writeBundle({ dir }) {
      if (dir === undefined) throw new Error('The build needs an output folder.')
      const packageInfo = await readFile(join(PACKAGE_FOLDER, 'package.json'), 'utf8')
      const { version } = JSON.parse(packageInfo) as { version: string }
      const targetFolder = join(dir, 'assets', `pdfjs-${version}`)
      await Promise.all(
        ASSET_FOLDERS.map((folder) =>
          cp(join(PACKAGE_FOLDER, folder), join(targetFolder, folder), { recursive: true }),
        ),
      )
    },
  }
}
