import { describe, expect, it } from 'vitest'
import { createFile, REQUIRED_FILENAMES } from '../test/fixtures'
import { addFilesToSelection, replaceSelectedFile } from './fileSelection'

const EMPTY = { files: [], pendingSlots: [] }
const requiredFiles = REQUIRED_FILENAMES.map((name) => createFile(name))

function names({ files }: { readonly files: readonly File[] }): string[] {
  return files.map((file) => file.name)
}

describe('addFilesToSelection', () => {
  it('takes PDF and DOCX files in any letter case', () => {
    const selection = addFilesToSelection(EMPTY, [createFile('A.PDF'), createFile('b.docx')])
    expect(names(selection)).toEqual(['A.PDF', 'b.docx'])
    expect(selection.message).toBeNull()
  })

  it('names the files that it cannot take', () => {
    const large = createFile('large.pdf')
    Object.defineProperty(large, 'size', { value: 50 * 1024 * 1024 + 1 })
    const offered = [createFile('ok.pdf'), createFile('photo.png'), createFile('empty.pdf', ''), large]

    const selection = addFilesToSelection(EMPTY, offered)

    expect(names(selection)).toEqual(['ok.pdf'])
    expect(selection.message).toContain('Kimaradt: photo.png, empty.pdf, large.pdf.')
  })

  it('names the files above the limit of five', () => {
    const selection = addFilesToSelection(EMPTY, [...requiredFiles, createFile('sixth.pdf')])
    expect(names(selection)).toEqual(REQUIRED_FILENAMES)
    expect(selection.message).toContain('kimaradt: sixth.pdf')
  })

  it('ignores a file whose name is already selected', () => {
    const selection = addFilesToSelection({ files: requiredFiles.slice(0, 1), pendingSlots: [] }, [
      createFile(REQUIRED_FILENAMES[0].toUpperCase()),
    ])
    expect(names(selection)).toEqual([REQUIRED_FILENAMES[0]])
    expect(selection.message).toContain('már ki van választva')
  })

  it('fills the files that wait for replacement in order', () => {
    const selection = addFilesToSelection({ files: requiredFiles, pendingSlots: [1, 3] }, [
      createFile('new.pdf'),
    ])
    expect(names(selection)[1]).toBe('new.pdf')
    expect(selection.pendingSlots).toEqual([3])
    expect(selection.files).toHaveLength(5)
  })

  it('replaces the waiting file that has the same name', () => {
    const corrected = createFile(REQUIRED_FILENAMES[3], 'corrected content')
    const selection = addFilesToSelection({ files: requiredFiles, pendingSlots: [1, 3] }, [corrected])
    expect(selection.files[3]).toBe(corrected)
    expect(selection.pendingSlots).toEqual([1])
  })

  it('does not count the identical file as a replacement', () => {
    const selection = addFilesToSelection({ files: requiredFiles, pendingSlots: [1] }, [
      requiredFiles[1],
    ])
    expect(selection.pendingSlots).toEqual([1])
    expect(selection.message).toContain('már ki van választva')
  })
})

describe('replaceSelectedFile', () => {
  const current = { files: requiredFiles, pendingSlots: [2] }

  it('puts the new file in the place of the old one', () => {
    const replacement = createFile('new.docx')
    const selection = replaceSelectedFile(current, 2, replacement)
    expect(selection.files[2]).toBe(replacement)
    expect(selection).toMatchObject({ pendingSlots: [], message: null })
  })

  it.each([
    ['an unsupported file', createFile('photo.png'), 'Csak PDF vagy DOCX'],
    ['the same file', requiredFiles[2], 'Ugyanazt a fájlt'],
    ['a name that another file has', createFile(REQUIRED_FILENAMES[0]), 'már ki van választva'],
  ])('refuses %s', (_, replacement, message) => {
    const selection = replaceSelectedFile(current, 2, replacement)
    expect(selection).toMatchObject(current)
    expect(selection.message).toContain(message)
  })
})
