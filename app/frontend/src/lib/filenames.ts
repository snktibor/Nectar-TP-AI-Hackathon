/** Last path segment of a filename that may carry a Windows or POSIX path. */
export function baseFilename(filename: string): string {
  const path = filename.trim().replace(/\\/g, '/')
  return path.split('/').pop() ?? path
}

/** Key for comparing filenames regardless of path and letter case. */
export function filenameKey(filename: string): string {
  return baseFilename(filename).toLowerCase()
}

export function isSameFilename(first: string, second: string): boolean {
  return filenameKey(first) === filenameKey(second)
}
