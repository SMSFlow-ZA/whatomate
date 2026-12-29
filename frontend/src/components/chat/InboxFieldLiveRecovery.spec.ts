// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@/i18n/locales/en.json'
import InboxFieldPanel from './InboxFieldPanel.vue'

const mock = vi.hoisted(() => ({
  definitions: vi.fn(),
  values: vi.fn(),
  save: vi.fn(),
}))
vi.mock('@/services/inbox', () => ({
  inboxService: {
    settings: async () => ({ data: { data: { enabled: true } } }),
    fieldDefinitions: mock.definitions,
    fieldValues: mock.values,
    setFieldValue: mock.save,
  },
}))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
const field = {
  id: 'field',
  key: 'reference',
  label: 'Review reference',
  scope: 'case',
  kind: 'text',
  revision: 1,
}
const envelope = (value: unknown) => ({ data: { data: value } })
let app: ReturnType<typeof createApp> | undefined, root: HTMLElement
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
async function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(InboxFieldPanel, {
    contact: 'contact',
    account: 'account',
    caseId: 'case',
    canWrite: true,
  })
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  const vm = app.mount(root)
  await settle()
  return (vm.$ as unknown as { setupState: Record<string, any> }).setupState
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  mock.definitions.mockResolvedValue(envelope({ definitions: [field] }))
  mock.values.mockResolvedValue(
    envelope({
      subject_id: 'case',
      values: [{ definition_id: 'field', value: 'Original' }],
    }),
  )
})
afterEach(() => {
  app?.unmount()
  app = undefined
  root?.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('checks permission during a draft even without live transport and stages newer values', async () => {
  const state = await mount()
  state.update('field', 'Unsent authored value')
  mock.values.mockResolvedValue(
    envelope({
      subject_id: 'case',
      values: [{ definition_id: 'field', value: 'Changed remotely' }],
    }),
  )
  await vi.advanceTimersByTimeAsync(30000)
  await settle()
  expect(state.values.field).toBe('Unsent authored value')
  expect(state.stored.field).toBe('Original')
  expect(state.staged).toBe(true)
  expect(root.textContent).toContain('Your current edits are protected.')
  expect(mock.save).not.toHaveBeenCalled()
  await state.cancelField('field')
  await settle()
  expect(state.values.field).toBe('Changed remotely')
})

it('retains a recoverable private draft on network failure but clears it on confirmed read denial', async () => {
  const state = await mount()
  state.update('field', 'Private draft')
  mock.values.mockRejectedValue(new Error('offline'))
  await vi.advanceTimersByTimeAsync(30000)
  await settle()
  expect(state.values.field).toBe('Private draft')
  expect(root.querySelector('input')?.value).toBe('Private draft')
  mock.values.mockRejectedValue({ response: { status: 403 } })
  await vi.advanceTimersByTimeAsync(30000)
  await settle()
  expect(state.values).toEqual({})
  expect(state.stored).toEqual({})
  expect(state.definitions).toEqual([])
  expect(root.querySelector('input')).toBeNull()
  expect(root.textContent).toContain('Access changed.')
  expect(mock.save).not.toHaveBeenCalled()
})
