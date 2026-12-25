import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useLazyModule } from './useLazyModule'

it('can repeat a failed download', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const load = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    .mockResolvedValue('module')
  const { result } = renderHook(() => useLazyModule(load))
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.status).toBe('error'))

  act(() => result.current.retry())

  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', module: 'module' }))
  expect(load).toHaveBeenCalledTimes(2)
})
