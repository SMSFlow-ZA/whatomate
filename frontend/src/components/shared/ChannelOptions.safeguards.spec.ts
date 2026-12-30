// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChannelOptions from './ChannelOptions.vue'
import { initialChannelOptions } from '@/lib/channels'
import api from '@/services/api'
vi.mock('@/services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
let root: HTMLDivElement, app: ReturnType<typeof createApp>
const connection = {
  id: 'c1',
  name: 'Synthetic connection',
  max_segments: 3,
  capabilities: { text: true, inbound: false },
}
const options = ref(initialChannelOptions()),
  text = ref('')
const blocked = vi.fn(),
  preview = vi.fn()
async function flush() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
async function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () =>
      h(ChannelOptions, {
        modelValue: options.value,
        'onUpdate:modelValue': (v) => (options.value = v),
        text: text.value,
        onBlocked: blocked,
        onPreview: preview,
      }),
  })
  app.mount(root)
  await flush()
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  options.value = initialChannelOptions()
  text.value = ''
  vi.mocked(api.get).mockResolvedValue({
    data: {
      connections: [connection],
      dispatch_stopped: false,
      outbound_held: false,
    },
  } as any)
  vi.mocked(api.post).mockResolvedValue({
    data: { segments: 1, encoding: 'GSM-7' },
  } as any)
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.useRealTimers()
})
describe('channel composition safeguards', () => {
  it('keeps WhatsApp as default and never silently enables fallback or consent', async () => {
    await mount()
    expect(options.value.channel).toBe('whatsapp')
    expect(options.value.fallback_enabled).toBe(false)
    expect(options.value.consent_confirmed).toBe(false)
    expect(blocked).toHaveBeenLastCalledWith(false)
    expect(api.post).not.toHaveBeenCalled()
  })
  it('shows an empty counter and one-way capabilities without calling a provider', async () => {
    options.value = {
      ...initialChannelOptions(),
      channel: 'sms',
      connection_id: 'c1',
    }
    await mount()
    expect(root.textContent).toContain('0 characters')
    expect(root.textContent).toContain('0 of 3 segments')
    expect(root.textContent).toContain('One-way SMS')
    expect(blocked).toHaveBeenLastCalledWith(true)
    expect(api.post).not.toHaveBeenCalled()
  })
  it('counts characters separately from encoded units and blocks until consent and a valid preview', async () => {
    options.value = {
      ...initialChannelOptions(),
      channel: 'sms',
      connection_id: 'c1',
    }
    text.value = '^😀'
    vi.mocked(api.post).mockResolvedValue({
      data: { segments: 1, encoding: 'UTF-16' },
    } as any)
    await mount()
    await vi.advanceTimersByTimeAsync(301)
    await flush()
    expect(root.textContent).toContain('2 characters')
    expect(root.textContent).toContain('UTF-16')
    expect(blocked).toHaveBeenLastCalledWith(true)
    options.value = { ...options.value, consent_confirmed: true }
    await flush()
    expect(blocked).toHaveBeenLastCalledWith(false)
  })
  it.each([
    { dispatch_stopped: true, outbound_held: false },
    { dispatch_stopped: false, outbound_held: true },
    {},
  ])('fails closed for a hold or missing hold metadata %j', async (flags) => {
    vi.mocked(api.get).mockResolvedValue({
      data: { connections: [connection], ...flags },
    } as any)
    options.value = {
      ...initialChannelOptions(),
      channel: 'sms',
      connection_id: 'c1',
      consent_confirmed: true,
    }
    text.value = 'Test'
    await mount()
    await vi.advanceTimersByTimeAsync(301)
    await flush()
    expect(blocked).toHaveBeenLastCalledWith(true)
    expect(root.textContent).toMatch(/paused by the host|status is unavailable/)
  })
  it('ignores a late preview after text changed and offers a safe retry after failure', async () => {
    let finish!: (value: any) => void
    vi.mocked(api.post).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    )
    options.value = {
      ...initialChannelOptions(),
      channel: 'sms',
      connection_id: 'c1',
      consent_confirmed: true,
    }
    text.value = 'Old'
    await mount()
    await vi.advanceTimersByTimeAsync(301)
    text.value = 'Latest'
    await flush()
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 422 } })
    await vi.advanceTimersByTimeAsync(301)
    await flush()
    finish({ data: { segments: 1, encoding: 'GSM-7' } })
    await flush()
    expect(root.textContent).toContain('SMS exceeds the segment limit')
    expect(blocked).toHaveBeenLastCalledWith(true)
    Array.from(root.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Retry segment'))!
      .click()
    await flush()
    await vi.advanceTimersByTimeAsync(301)
    await flush()
    expect(blocked).toHaveBeenLastCalledWith(false)
  })
})
