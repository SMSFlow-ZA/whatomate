// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AIConnectionsPanel from './AIConnectionsPanel.vue'
import { api } from '@/services/api'
vi.mock('@/services/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}))
const zero = '00000000-0000-0000-0000-000000000000'
let root: HTMLDivElement, app: ReturnType<typeof createApp>, settings: any
async function flush() {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
async function mount() {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(AIConnectionsPanel, { aiEnabled: false }) })
  app.mount(root)
  await flush()
}
function label(text: string) {
  const el = Array.from(root.querySelectorAll('label')).find(
    (x) =>
      x.querySelector('span')?.textContent === text ||
      x.textContent?.trim() === text,
  )
  return el?.querySelector('input,select') as
    | HTMLInputElement
    | HTMLSelectElement
}
function button(text: string) {
  return Array.from(root.querySelectorAll('button')).find(
    (x) => x.textContent?.trim() === text,
  )!
}
async function set(el: HTMLInputElement | HTMLSelectElement, value: string) {
  el.value = value
  el.dispatchEvent(
    new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
  )
  await flush()
}
async function check(text: string) {
  const el = label(text) as HTMLInputElement
  el.checked = true
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}
const profile = () => ({
  id: 'profile',
  name: 'Synthetic Foundry',
  model: 'demo-chat',
  endpoint_id: 'foundry',
  enabled: true,
  ready: true,
  revision: 4,
})
beforeEach(() => {
  vi.clearAllMocks()
  window.confirm = vi.fn().mockReturnValue(true)
  settings = {
    enabled: true,
    can_write: true,
    connections: [],
    assignments: [],
    endpoints: [
      {
        id: 'foundry',
        label: 'Approved Foundry',
        kind: 'foundry',
        host: 'synthetic.openai.azure.com',
        local_only: false,
      },
      {
        id: 'gateway',
        label: 'Approved gateway',
        kind: 'compatible',
        host: 'gateway.example.test',
        local_only: true,
      },
    ],
    accounts: [{ id: 'account', name: 'Synthetic WhatsApp' }],
  }
  vi.mocked(api.get).mockImplementation(
    async () => ({ data: { data: structuredClone(settings) } }) as any,
  )
  vi.mocked(api.put).mockResolvedValue({ data: { data: {} } } as any)
  vi.mocked(api.post).mockResolvedValue({
    data: { data: { latency_ms: 12 } },
  } as any)
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.restoreAllMocks()
})
describe('AI connection review workflow', () => {
  it('clears prior approval when refreshed configuration changes and fails closed on stale lookups', async () => {
    settings.connections = [profile()]
    await mount()
    await set(label('Connection'), 'profile')
    await check(
      'I acknowledge and approve the data shared with this AI connection.',
    )
    expect(button('Save assignment').disabled).toBe(false)
    settings.connections[0].revision = 5
    button('Refresh connections').click()
    await flush()
    expect(button('Save assignment').disabled).toBe(true)
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'))
    button('Refresh connections').click()
    await flush()
    expect(button('Test connection').disabled).toBe(true)
    expect(button('Save assignment').disabled).toBe(true)
    expect(button('Refresh connections').disabled).toBe(false)
  })
  it('keeps creation, testing and activation separate and validates required fields', async () => {
    await mount()
    expect(root.textContent).toContain('No AI connections')
    expect(button('Save connection').disabled).toBe(true)
    expect(root.textContent).toContain('Saving a connection does not verify it')
    expect(root.textContent).toContain('Enable and save AI Responses above')
    await set(label('Connection name'), 'Synthetic')
    await set(label('Approved endpoint'), 'foundry')
    expect(label('Deployment name')).toBeTruthy()
    expect(label('API key').getAttribute('type')).toBe('password')
    await set(label('Deployment name'), 'demo-chat')
    expect(button('Save connection').disabled).toBe(true)
    await set(label('API key'), 'synthetic-test-key')
    expect(button('Save connection').disabled).toBe(false)
    button('Save connection').click()
    await flush()
    expect(api.post).toHaveBeenCalledWith(
      '/chatbot/ai-connections',
      expect.objectContaining({ credential: 'synthetic-test-key' }),
    )
    expect(root.textContent).toContain(
      'AI Responses and existing assignments are unchanged',
    )
    expect(label('Gateway token').value).toBe('')
    expect(api.put).not.toHaveBeenCalled()
  })
  it('requires a fresh acknowledgement after every data choice and submits the exact revision', async () => {
    settings.connections = [profile()]
    await mount()
    await set(label('Connection'), 'profile')
    expect(button('Save assignment').disabled).toBe(true)
    expect(root.textContent).toContain('configured system instructions')
    await check(
      'I acknowledge and approve the data shared with this AI connection.',
    )
    expect(button('Save assignment').disabled).toBe(false)
    await check('Include conversation history')
    expect(button('Save assignment').disabled).toBe(true)
    await check(
      'I acknowledge and approve the data shared with this AI connection.',
    )
    button('Save assignment').click()
    await flush()
    expect(api.put).toHaveBeenCalledWith(
      '/chatbot/ai-connections/assignment',
      expect.objectContaining({
        account_id: zero,
        connection_id: 'profile',
        include_history: true,
        include_context: false,
        data_sharing_acknowledged: true,
        connection_revision: 4,
      }),
    )
  })
  it('does not silently qualify a new or stale profile', async () => {
    settings.connections = [{ ...profile(), ready: false }]
    await mount()
    expect(root.textContent).toContain('Needs a connection test')
    expect(
      Array.from(label('Connection').querySelectorAll('option')).some(
        (x) => x.value === 'profile',
      ),
    ).toBe(false)
    root
      .querySelector('form[aria-labelledby="ai-assignment-heading"]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(api.post).not.toHaveBeenCalled()
  })
  it('shows safe test failures and refreshes readiness without exposing provider content', async () => {
    settings.connections = [profile()]
    await mount()
    vi.mocked(api.post).mockImplementationOnce(async () => {
      settings.connections[0].ready = false
      throw {
        isAxiosError: true,
        response: {
          data: {
            message: 'raw private payload',
            data: { category: 'authentication_failed', latency_ms: 15 },
          },
        },
      }
    })
    button('Test connection').click()
    await flush()
    expect(root.textContent).toContain('The provider rejected the credential')
    expect(root.textContent).not.toContain('raw private payload')
    expect(root.textContent).toContain('Needs a connection test')
    expect(api.put).not.toHaveBeenCalled()
  })
  it('explains assigned edit and delete restrictions and does not substitute a provider', async () => {
    settings.connections = [profile()]
    settings.assignments = [
      {
        account_id: zero,
        connection_id: 'profile',
        include_history: false,
        include_context: false,
      },
    ]
    await mount()
    expect(button('Edit').disabled).toBe(true)
    expect(button('Delete').disabled).toBe(true)
    expect(root.textContent).toContain('does not select another model')
    button('Disable').click()
    await flush()
    expect(window.confirm).toHaveBeenCalled()
    expect(api.post).toHaveBeenCalledWith(
      '/chatbot/ai-connections/profile/disable',
    )
    expect(api.put).not.toHaveBeenCalled()
  })
  it('retains an uncertain save without encouraging another create', async () => {
    await mount()
    await set(label('Connection name'), 'Synthetic')
    await set(label('Approved endpoint'), 'foundry')
    await set(label('Deployment name'), 'demo-chat')
    await set(label('API key'), 'synthetic-test-key')
    vi.mocked(api.post).mockRejectedValueOnce({ isAxiosError: true })
    button('Save connection').click()
    await flush()
    expect(root.textContent).toContain('The save outcome is uncertain')
    expect(button('Save connection').disabled).toBe(true)
    expect(label('Connection name').value).toBe('Synthetic')
    expect(label('API key').value).toBe('')
    root
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(api.post).toHaveBeenCalledTimes(1)
  })
  it('distinguishes a failed lookup from an empty list and permits a read-only retry', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'))
    await mount()
    expect(root.textContent).toContain('AI connections could not load')
    expect(root.textContent).not.toContain('No AI connections')
    button('Retry loading connections').click()
    await flush()
    expect(root.textContent).toContain('No AI connections')
  })
  it('keeps scoped saved assignment data visible without granting mutation rights', async () => {
    settings.can_write = false
    settings.connections = [profile()]
    settings.assignments = [
      {
        account_id: zero,
        connection_id: 'profile',
        include_history: true,
        include_context: false,
      },
    ]
    await mount()
    expect(button('Save assignment')).toBeUndefined()
    expect(button('Save connection')).toBeUndefined()
    expect(
      (label('Include conversation history') as HTMLInputElement).checked,
    ).toBe(true)
    expect(label('Include conversation history').disabled).toBe(true)
  })
})
