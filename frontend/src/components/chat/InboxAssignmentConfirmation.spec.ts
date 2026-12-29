// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import InboxAssignmentDialog from './InboxAssignmentDialog.vue'
const mocks = vi.hoisted(() => ({
  assignmentOptions: vi.fn(),
  assignConversation: vi.fn(),
}))
vi.mock('@/services/inbox', () => ({ inboxService: mocks }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const row = {
  agent_id: 'agent-a',
  name: 'Synthetic supervisor review',
  max_active: 1,
  active: 1,
  available: true,
  assignment_reason: 'rate_limited',
  max_assignments: 1,
  window_seconds: 60,
  assignments: 1,
}
const current = { id: 'case-a', version: 4, status: 'open', assignee_id: null }
const envelope = (data: unknown) => ({ data: { data } })
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
let app: ReturnType<typeof createApp>, root: HTMLElement
function mount() {
  const input = reactive({
    account: 'account-a',
    contact: 'contact-a',
    modelValue: false,
  })
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(InboxAssignmentDialog, input) })
  app.mount(root)
  const state = (app._instance!.subTree.component as any).setupState
  input.modelValue = true
  return { input, state }
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.assignmentOptions.mockResolvedValue(
    envelope({ agents: [row], case: current, can_override: true }),
  )
  mocks.assignConversation.mockResolvedValue(
    envelope({ case: { ...current, version: 5, assignee_id: row.agent_id } }),
  )
})
afterEach(() => {
  app?.unmount()
  root?.remove()
})
it('requires a separate review and confirmation for an override and records the exact reason', async () => {
  const { state } = mount()
  await settle()
  state.reason = 'Customer escalation approved'
  await state.choose(row)
  await settle()
  expect(mocks.assignConversation).not.toHaveBeenCalled()
  expect(state.overrideReview.reason).toBe('Customer escalation approved')
  expect(document.activeElement?.id).toBe('inbox-override-heading')
  expect(document.body.textContent).toContain('inboxRouting.overrideRechecks')
  await state.confirmOverride()
  await settle()
  expect(mocks.assignConversation).toHaveBeenCalledWith(
    'account-a',
    'contact-a',
    'case-a',
    4,
    'agent-a',
    'Customer escalation approved',
  )
})
it('cancels without a write and does not attach an override reason to an unrestricted assignment', async () => {
  const { state } = mount()
  await settle()
  state.reason = 'A recorded reason'
  await state.choose(row)
  await state.cancelOverride()
  expect(mocks.assignConversation).not.toHaveBeenCalled()
  await state.choose({
    ...row,
    active: 0,
    max_assignments: 0,
    assignment_reason: '',
  })
  expect(mocks.assignConversation).toHaveBeenCalledWith(
    'account-a',
    'contact-a',
    'case-a',
    4,
    'agent-a',
    undefined,
  )
})
it('rejects lost override authority and changed case versions at confirmation', async () => {
  const { state } = mount()
  await settle()
  state.reason = 'A recorded reason'
  await state.choose(row)
  state.canOverride = false
  await state.confirmOverride()
  expect(mocks.assignConversation).not.toHaveBeenCalled()
  state.canOverride = true
  state.current = { ...current, version: 5 }
  await state.confirmOverride()
  expect(mocks.assignConversation).not.toHaveBeenCalled()
})
it('requires refreshed options after a failed assignment instead of reusing a stale override', async () => {
  const { state } = mount()
  await settle()
  state.reason = 'A recorded reason'
  await state.choose(row)
  mocks.assignConversation.mockRejectedValue(new Error('changed permissions'))
  await state.confirmOverride()
  await settle()
  expect(state.overrideReview).toBeUndefined()
  expect(state.error).toBe('inboxQuality.assignmentChanged')
  await state.choose(row)
  expect(mocks.assignConversation).toHaveBeenCalledTimes(1)
  await state.load()
  await settle()
  expect(state.error).toBe('')
})
