// @vitest-environment happy-dom
import { createApp, nextTick, reactive, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import BrandingView from './BrandingView.vue'
const calls = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  reset: vi.fn(),
}))
const writable = ref(true)
const defaults = {
  display_name: 'SMSFlow',
  accent_color: '#00AEEF',
  logo_url: '/branding/default-logo.png',
  favicon_url: '/branding/default-icon.svg',
  custom: false,
  revision: 'a'.repeat(64),
  default_display_name: 'SMSFlow',
  default_logo_url: '/branding/default-logo.png',
  default_favicon_url: '/branding/default-icon.svg',
}
const brand = reactive({
  current: { ...defaults },
  loadError: false,
  loaded: true,
  load: calls.load,
  save: calls.save,
  reset: calls.reset,
})
vi.mock('@/stores/branding', () => ({
  defaultBranding: {
    display_name: 'SMSFlow',
    logo_url: '/branding/default-logo.png',
    favicon_url: '/branding/default-icon.svg',
  },
  useBrandingStore: () => brand,
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ hasPermission: () => writable.value }),
}))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
let app: ReturnType<typeof createApp> | undefined, root: HTMLElement
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(BrandingView)
  app.component('RouterLink', { template: '<a><slot /></a>' })
  app.config.globalProperties.$t = (key: string, fallback?: any) =>
    typeof fallback === 'string' ? fallback : key
  const vm = app.mount(root)
  return (vm.$ as unknown as { setupState: Record<string, any> }).setupState
}
const deferred = () => {
  let resolve!: (v: any) => void
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}
beforeEach(() => {
  vi.clearAllMocks()
  writable.value = true
  brand.current = { ...defaults }
  brand.loadError = false
  calls.load.mockResolvedValue(true)
  calls.save.mockImplementation(async (form: FormData) => {
    brand.current = {
      ...brand.current,
      display_name: form.get('display_name') as string,
      accent_color: form.get('accent_color') as string,
      revision: 'b'.repeat(64),
    }
  })
  calls.reset.mockImplementation(async () => {
    brand.current = { ...defaults }
  })
})
afterEach(() => {
  app?.unmount()
  app = undefined
  root?.remove()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it('distinguishes loading from lack of permission and blocks changes until verified', async () => {
  const pending = deferred()
  calls.load.mockReturnValueOnce(pending.promise)
  const state = mount()
  await settle()
  expect(root.textContent).toContain('Loading published branding')
  expect(root.textContent).not.toContain(
    'An administrator with branding permission',
  )
  expect((root.querySelector('#brand-name') as HTMLInputElement).disabled).toBe(
    true,
  )
  pending.resolve(true)
  await settle()
  expect(state.ready).toBe(true)
})
it('keeps preview edits local and shows the default favicon rather than hiding it', async () => {
  const state = mount()
  await settle()
  state.name = 'Demo Support'
  state.accent = '#6750A4'
  state.setDefault('favicon', true)
  await settle()
  expect(brand.current.display_name).toBe('SMSFlow')
  expect(root.textContent).toContain('Welcome to Demo Support')
  expect(calls.save).not.toHaveBeenCalled()
  const icons = root.querySelectorAll('img[alt="Browser icon preview"]')
  expect(icons).toHaveLength(2)
  expect((icons[0] as HTMLImageElement).getAttribute('src')).toBe(
    defaults.default_favicon_url,
  )
})
it('explains invalid values without publishing and focuses the first affected field', async () => {
  const state = mount()
  await settle()
  state.name = ''
  state.accent = 'not-a-colour'
  await state.save()
  await settle()
  expect(calls.save).not.toHaveBeenCalled()
  expect(root.querySelectorAll('[aria-invalid="true"]')).toHaveLength(2)
  expect(document.activeElement?.id).toBe('brand-name')
  expect(root.textContent).toContain('six-digit colour')
  expect(root.textContent).toContain('1–80 characters')
})
it('preserves a stale editor and requires a deliberate reload before a second save', async () => {
  const state = mount()
  await settle()
  state.name = 'Unsaved draft'
  calls.save.mockRejectedValueOnce({
    response: { status: 409, data: { data: { code: 'branding_conflict' } } },
  })
  await state.save()
  await settle()
  expect(state.name).toBe('Unsaved draft')
  expect(state.mustReload).toBe(true)
  expect(
    (calls.save.mock.calls[0][0] as FormData).get('expected_revision'),
  ).toBe('a'.repeat(64))
  await state.save()
  expect(calls.save).toHaveBeenCalledTimes(1)
  state.reloadPublished()
  await settle()
  expect(state.discardOpen).toBe(true)
  expect(calls.load).toHaveBeenCalledTimes(1)
  state.cancelDiscard()
  await settle()
  expect(state.name).toBe('Unsaved draft')
  calls.load.mockImplementationOnce(async () => {
    brand.current = {
      ...defaults,
      display_name: 'Colleague published',
      revision: 'c'.repeat(64),
    }
    return true
  })
  state.reloadPublished()
  state.confirmDiscard()
  await settle()
  expect(state.name).toBe('Colleague published')
  expect(state.mustReload).toBe(false)
})
it('keeps valid draft values on quota failure and does not claim successful publication', async () => {
  const state = mount()
  await settle()
  state.name = 'Protected draft'
  calls.save.mockRejectedValueOnce({
    response: { status: 409, data: { data: { code: 'plan_limit_reached' } } },
  })
  await state.save()
  await settle()
  expect(state.name).toBe('Protected draft')
  expect(state.mustReload).toBe(false)
  expect(state.success).toBe('')
  expect(root.textContent).toContain('Storage allowance reached')
})
it('holds an uncertain save for reconciliation rather than automatically retrying', async () => {
  const state = mount()
  await settle()
  state.name = 'Uncertain draft'
  calls.save.mockRejectedValueOnce(new Error('Network failed'))
  await state.save()
  await settle()
  await state.save()
  expect(calls.save).toHaveBeenCalledTimes(1)
  expect(state.name).toBe('Uncertain draft')
  expect(root.textContent).toContain('check the outcome before trying again')
})
it('requires reset confirmation and shows reset-specific processing', async () => {
  const state = mount()
  await settle()
  state.resetOpen = true
  await settle()
  expect(calls.reset).not.toHaveBeenCalled()
  const pending = deferred()
  calls.reset.mockReturnValueOnce(pending.promise)
  const task = state.reset()
  await settle()
  expect(document.body.textContent).toContain('Resetting branding')
  expect(calls.reset).toHaveBeenCalledWith('a'.repeat(64))
  pending.resolve(undefined)
  await task
  await settle()
  expect(state.resetOpen).toBe(false)
  expect(root.textContent).toContain('branding restored')
})
it('clears native file selections after publication', async () => {
  const state = mount()
  await settle()
  const input = root.querySelector('#brand-logo') as HTMLInputElement
  Object.defineProperty(input, 'value', {
    value: 'C:\\fakepath\\review.png',
    writable: true,
    configurable: true,
  })
  state.logo = new File(['fixture'], 'review.png', { type: 'image/png' })
  await state.save()
  await settle()
  expect(input.value).toBe('')
  expect(state.logo).toBeUndefined()
  expect(state.dirty).toBe(false)
})
it('rejects unsupported files without losing other authored values', async () => {
  const state = mount()
  await settle()
  state.name = 'Keep this name'
  await state.selectImage(
    new File(['svg'], 'logo.svg', { type: 'image/svg+xml' }),
    'logo',
  )
  await settle()
  expect(state.name).toBe('Keep this name')
  expect(state.errors.logo).toContain('PNG or JPEG')
  expect(state.logo).toBeUndefined()
  expect(calls.save).not.toHaveBeenCalled()
})
it('keeps writes and reset unavailable to ordinary staff', async () => {
  writable.value = false
  const state = mount()
  await settle()
  await state.save()
  await state.reset()
  expect(calls.save).not.toHaveBeenCalled()
  expect(calls.reset).not.toHaveBeenCalled()
  expect((root.querySelector('#brand-name') as HTMLInputElement).disabled).toBe(
    true,
  )
  expect(root.textContent).toContain(
    'An administrator with branding permission',
  )
})
it('cancels a replaced image check and revokes its object URL', async () => {
  const images: any[] = []
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 64
      naturalHeight = 64
      src = ''
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor() {
        images.push(this)
      }
    },
  )
  const create = vi
    .spyOn(URL, 'createObjectURL')
    .mockReturnValueOnce('blob:first')
    .mockReturnValueOnce('blob:second')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const state = mount()
  await settle()
  const first = state.selectImage(
    new File(['a'], 'first.png', { type: 'image/png' }),
    'logo',
  )
  const second = state.selectImage(
    new File(['b'], 'second.png', { type: 'image/png' }),
    'logo',
  )
  expect(images[0].onload).toBeNull()
  images[1].onload()
  await Promise.all([first, second])
  expect(create).toHaveBeenCalledTimes(2)
  expect(revoke).toHaveBeenCalledWith('blob:first')
  expect(state.logo.name).toBe('second.png')
  expect(state.checking).toEqual([])
})
it('bounds image validation time and leaves the published asset unchanged', async () => {
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      onload = null
      onerror = null
    },
  )
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pending')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const state = mount()
  await settle()
  vi.useFakeTimers()
  const task = state.selectImage(
    new File(['a'], 'slow.png', { type: 'image/png' }),
    'logo',
  )
  await vi.advanceTimersByTimeAsync(10000)
  await task
  expect(state.errors.logo).toContain('timed out')
  expect(state.logo).toBeUndefined()
  expect(brand.current.logo_url).toBe(defaults.logo_url)
  expect(revoke).toHaveBeenCalledWith('blob:pending')
  expect(state.checking).toEqual([])
})
it('retains the published identity and offers recovery after a failed load', async () => {
  calls.load.mockImplementationOnce(async () => {
    brand.loadError = true
    return false
  })
  mount()
  await settle()
  expect(root.textContent).toContain('Published branding could not be loaded')
  expect(root.textContent).toContain('Reload published branding')
  expect((root.querySelector('#brand-name') as HTMLInputElement).disabled).toBe(
    true,
  )
  expect(calls.save).not.toHaveBeenCalled()
})
