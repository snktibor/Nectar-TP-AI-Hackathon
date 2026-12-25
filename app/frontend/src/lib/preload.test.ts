import { expect, it, vi } from 'vitest'
import { preload } from './preload'

it('only logs a failed download, because the first real use tries again', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const error = new Error('offline')
  preload(() => Promise.reject(error))
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.any(String), error))
})
