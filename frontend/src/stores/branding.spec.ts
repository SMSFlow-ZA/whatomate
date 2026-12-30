// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { useBrandingStore } from './branding'
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/services/api', () => ({ api }))
const profile = (name: string) => ({
  display_name: name,
  accent_color: '#6750A4',
  logo_url: '/branding/logo.png',
  favicon_url: '/branding/favicon.png',
  custom: true,
  revision: 'a'.repeat(64),
})
const envelope = (name: string) => ({ data: { data: profile(name) } })
const deferred = () => {
  let resolve!: (v: any) => void, reject!: (v: any) => void
  const promise = new Promise<any>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})
it('keeps the last successful identity and title on read failure or malformed metadata', async () => {
  const store = useBrandingStore()
  api.get.mockResolvedValueOnce(envelope('Published desk'))
  expect(await store.load()).toBe(true)
  api.get.mockRejectedValueOnce(new Error('Temporary outage'))
  expect(await store.load()).toBe(false)
  expect(store.current.display_name).toBe('Published desk')
  expect(document.title).toBe('Published desk')
  expect(store.loadError).toBe(true)
  api.get.mockResolvedValueOnce({ data: { data: { display_name: 'bad' } } })
  expect(await store.load()).toBe(false)
  expect(store.current.display_name).toBe('Published desk')
})
it('ignores an old read after successful publication', async () => {
  const store = useBrandingStore(),
    pending = deferred()
  api.get.mockReturnValueOnce(pending.promise)
  const read = store.load()
  api.put.mockResolvedValueOnce(envelope('New branding'))
  await store.save(new FormData())
  pending.resolve(envelope('Old branding'))
  expect(await read).toBe(false)
  expect(store.current.display_name).toBe('New branding')
  expect(store.loadError).toBe(false)
})
it('does not let a late failure replace a newer successful read', async () => {
  const store = useBrandingStore(),
    pending = deferred()
  api.get
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(envelope('Current branding'))
  const older = store.load()
  expect(await store.load()).toBe(true)
  pending.reject(new Error('Old outage'))
  expect(await older).toBe(false)
  expect(store.current.display_name).toBe('Current branding')
  expect(store.loadError).toBe(false)
})
it('does not apply a read while a mutation is unresolved, then accepts its result', async () => {
  const store = useBrandingStore(),
    pending = deferred()
  api.put.mockReturnValueOnce(pending.promise)
  const save = store.save(new FormData())
  api.get.mockResolvedValueOnce(envelope('Before commit'))
  expect(await store.load()).toBe(false)
  pending.resolve(envelope('After commit'))
  await save
  expect(store.current.display_name).toBe('After commit')
})
it('sends the reviewed state when resetting and preserves the prior identity on failure', async () => {
  const store = useBrandingStore()
  store.apply(profile('Published'))
  api.delete.mockRejectedValueOnce({ response: { status: 409 } })
  await expect(store.reset('b'.repeat(64))).rejects.toBeTruthy()
  expect(api.delete).toHaveBeenCalledWith('/branding', {
    headers: { 'If-Match': 'b'.repeat(64) },
  })
  expect(store.current.display_name).toBe('Published')
})
