// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/i18n/locales/en.json'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import TemplatesView from './TemplatesView.vue'
import TemplateDetailView from './TemplateDetailView.vue'
import ChatView from '@/views/chat/ChatView.vue'
import ConversationNotes from '@/components/chat/ConversationNotes.vue'
import { TooltipProvider } from '@/components/ui/tooltip'
vi.mock('@/router', () => ({ default: { push: vi.fn() } }))
vi.mock('@/services/websocket', () => ({ wsService: { setCurrentContact: vi.fn(), disconnect: vi.fn() } }))
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

let root: HTMLDivElement, app: ReturnType<typeof createApp> | undefined
let empty = false
const contact = { id: 'c1', name: 'Review contact', phone_number: '12025550187', tags: [], metadata: {}, unread_count: 0, status: 'active', service_window_open: true, whatsapp_account: 'Demo support' }
const template = { id: 't1', name: 'connection_check', display_name: 'Connection check', whatsapp_account: 'Demo support', language: 'en', category: 'UTILITY', status: 'DRAFT', header_type: 'NONE', header_content: '', body_content: 'Your requested connection check is ready.', footer_content: 'Synthetic review', buttons: [{ text: 'Review', type: 'QUICK_REPLY' }], created_at: '', updated_at: '' }
const permissions = (keys: string[]) => keys.map((key, i) => { const [resource, action] = key.split(':'); return { id: String(i), resource, action } })
const viewerKeys = ['chat:read', 'templates:read']
const writerKeys = [...viewerKeys, 'chat:write', 'contacts:write', 'templates:write', 'templates:delete', 'templates:sync', 'transfers:write', 'transfers:read', 'custom_actions:write', 'outgoing_calls:write']
function setRole(keys: string[]) {
  useAuthStore().setAuth({ user: { id: 'viewer', email: 'reviewer@example.test', full_name: 'Review user', organization_id: 'org', role: { id: 'role', name: keys.includes('chat:write') ? 'admin' : 'viewer', is_system: false, permissions: permissions(keys) } } })
}
async function flush() { for (let i = 0; i < 15; i++) { await Promise.resolve(); await nextTick() } }
async function mount(component: any, path: string, keys = viewerKeys, props = {}) {
  const pinia = createPinia(); setActivePinia(pinia); setRole(keys)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/chat/:contactId?', component: ChatView }, { path: '/templates/:id?', component: TemplatesView }] })
  await router.push(path); await router.isReady()
  root = document.createElement('div'); document.body.append(root)
  app = createApp({ render: () => h(TooltipProvider, {}, { default: () => h(component, props) }) })
  app.use(pinia).use(router).use(createI18n({ legacy: false, locale: 'en', messages: { en }, missingWarn: false, fallbackWarn: false })).mount(root)
  await flush()
}
function button(text: string) { return [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === text) }
beforeEach(() => {
  empty = false
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    const path = String(url)
    let data: any = {}
    if (path === '/contacts') data = { contacts: [contact], has_more: false }
    else if (path === '/contacts/c1') data = contact
    else if (path.includes('/messages')) data = { messages: [{ id: 'm1', contact_id: 'c1', whatsapp_account: 'Demo support', direction: 'incoming', message_type: 'text', content: { body: 'Synthetic reviewer enquiry' }, status: 'delivered', created_at: '2026-12-23T10:00:00Z' }], has_more: false }
    else if (path.includes('/notes')) data = { notes: [{ id: 'n1', content: 'Existing note', created_by_id: 'viewer', created_by_name: 'Review user', created_at: '' }], has_more: false }
    else if (path === '/templates') data = { templates: empty ? [] : [template], total: empty ? 0 : 1 }
    else if (path === '/templates/t1') data = template
    else if (path === '/accounts') data = { accounts: [{ id: 'a1', name: 'Demo support', business_calling_enabled: true }] }
    else if (path === '/tags') data = { tags: [] }
    else if (path === '/users') data = { users: [] }
    else if (path === '/custom-actions') data = { custom_actions: [] }
    else if (path.includes('/transfers')) data = { transfers: [] }
    return { data: { status: 'success', data } } as any
  })
  vi.spyOn(api, 'post').mockResolvedValue({ data: { data: {} } } as any)
  vi.spyOn(api, 'put').mockResolvedValue({ data: { data: {} } } as any)
  vi.spyOn(api, 'delete').mockResolvedValue({ data: {} } as any)
})
afterEach(() => { app?.unmount(); app = undefined; root?.remove(); localStorage.clear(); vi.restoreAllMocks() })

describe('permission-based read-only interface', () => {
  it('shows conversations without a composer, calls, transfers or write requests', async () => {
    await mount(ChatView, '/chat/c1')
    expect(root.textContent).toContain('Synthetic reviewer enquiry')
    expect(root.textContent).toContain('Read-only access')
    expect(root.querySelector('form')).toBeNull()
    expect(root.querySelector('textarea')).toBeNull()
    expect(api.post).not.toHaveBeenCalled()
    expect(api.put).not.toHaveBeenCalled()
    expect(api.delete).not.toHaveBeenCalled()
  })
  it('preserves agent composition and removes it when write permission is revoked', async () => {
    await mount(ChatView, '/chat/c1', writerKeys)
    expect(root.querySelector('form textarea')).not.toBeNull()
    setRole(viewerKeys); await flush()
    expect(root.querySelector('form')).toBeNull()
    expect(root.textContent).toContain('Read-only access')
    expect(api.post).not.toHaveBeenCalled()
  })
  it('shows View instead of Edit and hides creation, sync and deletion', async () => {
    await mount(TemplatesView, '/templates')
    expect(root.textContent).toContain('Connection check')
    expect(root.textContent).toContain('Read-only access')
    expect(root.querySelector('a[href="/templates/new"]')).toBeNull()
    expect(button('Sync from Meta')).toBeUndefined()
    expect(root.querySelector('button[aria-label="Delete"]')).toBeNull()
    expect(root.querySelector('button[aria-label="Edit"]')).toBeNull()
    expect(root.querySelector('a[href="/templates/t1"]')).not.toBeNull()
  })
  it('gives useful empty-state guidance without impossible actions', async () => {
    empty = true; await mount(TemplatesView, '/templates')
    expect(root.textContent).toContain('Ask a workspace administrator')
    expect(root.querySelector('table')).toBeNull()
    expect(root.querySelector('a[href="/templates/new"]')).toBeNull()
    expect(api.post).not.toHaveBeenCalled()
  })
  it('checks sync and delete separately from template write permission', async () => {
    await mount(TemplatesView, '/templates', [...viewerKeys, 'templates:sync'])
    expect(button('Sync from Meta')).toBeDefined()
    expect(root.querySelector('a[href="/templates/new"]')).toBeNull()
    expect(root.querySelector('button[aria-label="Delete"]')).toBeNull()
    setRole(writerKeys); await flush()
    expect(root.querySelector('a[href="/templates/new"]')).not.toBeNull()
  })
  it('renders readable template content and preview without draft publishing controls', async () => {
    await mount(TemplateDetailView, '/templates/t1')
    expect(root.textContent).toContain(template.body_content)
    expect(root.querySelector('[data-testid="template-read-only-details"]')).not.toBeNull()
    expect(button('Preview')).toBeDefined()
    expect(button('Publish')).toBeUndefined()
    expect(root.querySelector('input,textarea,select')).toBeNull()
    expect(api.get).not.toHaveBeenCalledWith('/accounts')
  })
  it('does not present a creation form on a direct new-template URL', async () => {
    await mount(TemplateDetailView, '/templates/new')
    expect(root.textContent).toContain('Your role cannot create templates')
    expect(root.textContent).toContain('Read-only access')
    expect(root.querySelector('input,textarea,select')).toBeNull()
    expect(api.post).not.toHaveBeenCalled()
  })
  it('keeps draft publishing available to permitted editors and removes it on revocation', async () => {
    await mount(TemplateDetailView, '/templates/t1', writerKeys)
    expect(button('Publish')).toBeDefined()
    expect(root.querySelector('textarea')).not.toBeNull()
    setRole(viewerKeys); await flush()
    expect(button('Publish')).toBeUndefined()
    expect(root.querySelector('textarea')).toBeNull()
  })
  it('allows note inspection without adding or editing even when the viewer authored the note', async () => {
    await mount(ConversationNotes, '/chat/c1', viewerKeys, { contactId: 'c1' })
    expect(root.textContent).toContain('Existing note')
    expect(root.querySelector('textarea')).toBeNull()
    expect(api.post).not.toHaveBeenCalled()
  })
  it('preserves note composition for permitted agents', async () => {
    await mount(ConversationNotes, '/chat/c1', writerKeys, { contactId: 'c1' })
    expect(root.querySelector('textarea')).not.toBeNull()
  })
})
