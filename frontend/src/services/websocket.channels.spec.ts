// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { describe, it, expect, vi } from 'vitest'
vi.mock('@/router', () => ({ default: { push: vi.fn() } }))
vi.mock('@/services/api', () => ({ contactsService: { markRead: vi.fn().mockResolvedValue({}) }, messagesService: {} }))
import { contactsService } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { wsService } from './websocket'
import { useContactsStore } from '@/stores/contacts'

describe('SMS websocket wire mapping', () => {
  it('preserves SMS identity and attempts before updating the open inbox', () => {
    setActivePinia(createPinia()); const store = useContactsStore()
    const contact = { id:'c1', phone_number:'27820000000', name:'Fixture', tags:[],status:'active',metadata:{},unread_count:0,service_window_open:false,created_at:'',updated_at:'' }
    store.contacts=[contact];store.setCurrentContact({...contact})
    const payload = { id:'m1',contact_id:'c1',channel:'sms',channel_connection_id:'connection',delivery_attempts:[{id:'a1',channel:'sms',status:'delivered',is_fallback:false}],direction:'incoming',status:'read',message_type:'text',content:{body:'Hello'},created_at:'2026-10-19T10:00:00Z',updated_at:'' }
    ;(wsService as any).handleNewMessage(store,payload)
    expect(store.messages[0].channel).toBe('sms')
    expect(store.messages[0].channel_connection_id).toBe('connection')
    expect(store.messages[0].delivery_attempts).toEqual(payload.delivery_attempts)
    expect(store.currentContact?.service_window_open).toBe(false)
  })
})


describe('read-only conversation updates', () => {
  it.each([false, true])('does not send read receipts unless chat write is granted: %s', async write => {
    vi.mocked(contactsService.markRead).mockClear()
    setActivePinia(createPinia())
    const auth = useAuthStore()
    auth.setAuth({ user: { id: 'u1', email: 'viewer@example.test', full_name: 'Viewer', organization_id: 'o1', role: { id: 'r1', name: 'custom', is_system: false, permissions: [{ id: 'p1', resource: 'chat', action: write ? 'write' : 'read' }] } } })
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const store = useContactsStore()
    const contact = { id: 'c1', phone_number: '12025550187', name: 'Synthetic contact', tags: [], status: 'active', metadata: {}, unread_count: 0, service_window_open: false, created_at: '', updated_at: '' }
    store.contacts = [contact]; store.setCurrentContact({ ...contact })
    ;(wsService as any).handleNewMessage(store, { id: 'm1', contact_id: 'c1', direction: 'incoming', status: 'delivered', message_type: 'text', content: { body: 'Synthetic update' }, created_at: '2026-12-23T10:00:00Z' })
    await Promise.resolve()
    expect(store.messages[0].content.body).toBe('Synthetic update')
    expect(contactsService.markRead).toHaveBeenCalledTimes(write ? 1 : 0)
    focus.mockRestore(); visibility.mockRestore()
  })
})
