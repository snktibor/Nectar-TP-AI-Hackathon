import { isSameFilename } from './filenames'
import { REQUIRED_DOCUMENT_COUNT } from './requiredDocuments'

const ACCEPTED_EXTENSIONS = ['.pdf', '.docx']
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024

/** Value of the `accept` attribute of the file inputs. */
export const ACCEPTED_FILE_TYPES = ACCEPTED_EXTENSIONS.join(',')

export const DUPLICATE_FILE_MESSAGE = 'Ez a fájl már ki van választva, nem töltöttük fel újra.'
const UNSUPPORTED_FILE_MESSAGE =
  'Csak PDF vagy DOCX fájl tölthető fel, maximum 50 MB méretben.'
const SAME_FILE_MESSAGE = 'Ugyanazt a fájlt nem lehet visszacserélni. Válassz másik fájlt.'

export interface FileSelection {
  readonly files: readonly File[]
  /** Positions of the files that still have to be replaced. */
  readonly pendingSlots: readonly number[]
  /** Why some of the offered files were not taken, or null when all were. */
  readonly message: string | null
}

function isUploadable(file: File): boolean {
  const name = file.name.toLowerCase()
  return (
    ACCEPTED_EXTENSIONS.some((extension) => name.endsWith(extension)) &&
    file.size > 0 &&
    file.size <= MAX_FILE_SIZE_BYTES
  )
}

function isIdenticalFile(first: File, second: File): boolean {
  return (
    first.name === second.name &&
    first.size === second.size &&
    first.lastModified === second.lastModified
  )
}

function describeRejectedFiles(
  offeredCount: number,
  unsupported: readonly File[],
  hasDuplicate: boolean,
  surplus: readonly File[],
): string | null {
  const names = (files: readonly File[]): string => files.map((file) => file.name).join(', ')
  const reasons: string[] = []
  if (unsupported.length > 0) {
    reasons.push(
      unsupported.length === offeredCount
        ? UNSUPPORTED_FILE_MESSAGE
        : `Kimaradt: ${names(unsupported)}. ${UNSUPPORTED_FILE_MESSAGE}`,
    )
  }
  if (hasDuplicate) reasons.push(DUPLICATE_FILE_MESSAGE)
  if (surplus.length > 0) {
    reasons.push(
      `Pontosan ${REQUIRED_DOCUMENT_COUNT} dokumentum szükséges, ezért kimaradt: ${names(surplus)}.`,
    )
  }
  return reasons.length > 0 ? reasons.join(' ') : null
}

/**
 * Adds files to the selection. Files that wait for replacement are filled first,
 * in order, unless a new file carries the name of one of them.
 */
export function addFilesToSelection(
  current: Pick<FileSelection, 'files' | 'pendingSlots'>,
  offered: readonly File[],
): FileSelection {
  const files = [...current.files]
  const pendingSlots = [...current.pendingSlots]
  const surplus: File[] = []
  let hasDuplicate = false

  const place = (file: File, slot: number): void => {
    files[slot] = file
    pendingSlots.splice(pendingSlots.indexOf(slot), 1)
  }

  for (const file of offered.filter(isUploadable)) {
    const sameNameSlot = files.findIndex((selected) => isSameFilename(selected.name, file.name))
    if (sameNameSlot !== -1) {
      if (pendingSlots.includes(sameNameSlot) && !isIdenticalFile(files[sameNameSlot], file)) {
        place(file, sameNameSlot)
      } else {
        hasDuplicate = true
      }
    } else if (pendingSlots.length > 0) {
      place(file, pendingSlots[0])
    } else if (files.length < REQUIRED_DOCUMENT_COUNT) {
      files.push(file)
    } else {
      surplus.push(file)
    }
  }

  const unsupported = offered.filter((file) => !isUploadable(file))
  return {
    files,
    pendingSlots,
    message: describeRejectedFiles(offered.length, unsupported, hasDuplicate, surplus),
  }
}

/** Replaces one selected file. A returned message means that nothing was replaced. */
export function replaceSelectedFile(
  current: Pick<FileSelection, 'files' | 'pendingSlots'>,
  slot: number,
  replacement: File,
): FileSelection {
  const reject = (message: string): FileSelection => ({ ...current, message })

  if (!isUploadable(replacement)) return reject(UNSUPPORTED_FILE_MESSAGE)
  if (isIdenticalFile(current.files[slot], replacement)) return reject(SAME_FILE_MESSAGE)
  const isNameTaken = current.files.some(
    (file, index) => index !== slot && isSameFilename(file.name, replacement.name),
  )
  if (isNameTaken) return reject(DUPLICATE_FILE_MESSAGE)

  return {
    files: current.files.map((file, index) => (index === slot ? replacement : file)),
    pendingSlots: current.pendingSlots.filter((pendingSlot) => pendingSlot !== slot),
    message: null,
  }
}
