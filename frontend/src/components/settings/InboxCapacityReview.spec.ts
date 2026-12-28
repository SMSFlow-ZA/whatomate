// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import InboxCapacityPresets from './InboxCapacityPresets.vue'
import InboxTeamCapacity from './InboxTeamCapacity.vue'
const mock = vi.hoisted(() => ({
  list: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  capacity: vi.fn(),
  setCapacity: vi.fn(),
}))
vi.mock('@/lib/toast',()=>({toast:{error:vi.fn(),success:vi.fn()}}))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({hasPermission: () => false}) }))
vi.mock('@/services/inboxRouting', () => ({ inboxRouting: {
 list: async () => ({data:{data:{policies:[]}}}),
 configuration: async () => ({data:{data:{configuration:null,can_write:false}}}),
}}))
const viewer = ref('viewer-a')
vi.mock('@/composables/useInboxViewerContext', () => ({
  useInboxViewerContext: () => viewer,
}))
vi.mock('@/services/inbox', () => ({
  inboxService: {
    settings: async () => ({ data: { data: { enabled: true } } }),
    capacityPresets: mock.list,
    previewCapacityPreset: mock.preview,
    applyCapacityPreset: mock.apply,
    saveCapacityPreset: mock.save,
    deleteCapacityPreset: mock.remove,
    teamCapacity: mock.capacity,
    setTeamCapacity: mock.setCapacity,
  },
}))
vi.mock('@/services/api', () => ({
  accountsService: { list: async () => ({ data: { data: { accounts: [] } } }) },
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
const envelope = (data: unknown) => ({ data: { data } })
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const deferred = () => {
  let resolve!: (value: any) => void
  const promise = new Promise<any>((r) => {
    resolve = r
  })
  return { promise, resolve }
}
let app: ReturnType<typeof createApp> | undefined, root: HTMLElement
function mount(component: any, props: Record<string, unknown>) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(component, props)
  app.config.globalProperties.$t = (key: string) => key
  const vm = app.mount(root)
  return (vm.$ as any).setupState
}
beforeEach(() => {
  vi.clearAllMocks()
  viewer.value = 'viewer-a'
  mock.list.mockResolvedValue(
    envelope({
      presets: [{ id: 'preset-a', name: 'Small team', max_active: 3 }],
    }),
  )
  mock.preview.mockResolvedValue(
    envelope({
      changes: [{ agent_id: 'agent-a', name: 'Agent A', before: 0, after: 3 }],
      confirmation: 'review-a',
    }),
  )
  mock.apply.mockResolvedValue(envelope({ applied: true }))
})
afterEach(() => {
  app?.unmount()
  root?.remove()
})
it('discards a late preset list after an organisation change', async () => {
  const first = deferred()
  mock.list
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(
      envelope({ presets: [{ id: 'b', name: 'Current organisation' }] }),
    )
  const state = mount(InboxCapacityPresets, {
    team: 'team-a',
    account: 'account-a',
    agents: ['agent-a'],
  })
  await settle()
  viewer.value = 'viewer-b'
  await settle()
  first.resolve(
    envelope({ presets: [{ id: 'old', name: 'Private old organisation' }] }),
  )
  await settle()
  expect(state.presets.map((v: any) => v.name)).toEqual([
    'Current organisation',
  ])
  expect(root.textContent).not.toContain('Private old organisation')
})
it('invalidates a preview on membership change and refuses applying its old confirmation', async () => {
  const agents = ref(['agent-a']),
    first = deferred()
  mock.preview.mockReturnValueOnce(first.promise)
  let state: any
  mount(
    {
      setup() {
        return () =>
          h(InboxCapacityPresets, {
            team: 'team-a',
            account: 'account-a',
            agents: agents.value,
            ref: (vm: any) => {
              if (vm) state = vm.$.setupState
            },
          })
      },
    },
    {},
  )
  await settle()
  state.selected = 'preset-a'
  await settle()
  const pending = state.preview()
  agents.value = ['agent-a', 'agent-b']
  await settle()
  first.resolve(envelope({ changes: [], confirmation: 'old-confirmation' }))
  await pending
  await settle()
  expect(state.reviewing).toBe(false)
  expect(state.busy).toBe(false)
  await state.apply()
  expect(mock.apply).not.toHaveBeenCalled()
})
it('does not allow direct application without a reviewed target and keeps zero in a saved preset', async () => {
  mock.save.mockResolvedValue(envelope({ preset: { id: 'zero' } }))
  const state = mount(InboxCapacityPresets, {
    team: 'team-a',
    account: 'account-a',
    agents: ['agent-a'],
  })
  await settle()
  await state.apply()
  expect(mock.apply).not.toHaveBeenCalled()
  state.name = 'Unlimited'
  state.maximum = 0
  await state.save()
  expect(mock.save).toHaveBeenCalledWith(
    { name: 'Unlimited', max_active: 0 },
    undefined,
  )
})
it('keeps the exact reviewed account and agent set in the application request', async () => {
  const state = mount(InboxCapacityPresets, {
    team: 'team-a',
    teamName: 'Support team',
    account: 'account-a',
    accountName: 'Support inbox',
    agents: ['agent-a'],
  })
  await settle()
  state.selected = 'preset-a'
  await settle()
  await state.preview()
  await settle()
  expect(document.body.textContent).toContain('Support inbox')
  expect(document.body.textContent).toContain('Support team')
  expect(mock.apply).not.toHaveBeenCalled()
  await state.apply()
  expect(mock.apply).toHaveBeenCalledWith('preset-a', {
    team_id: 'team-a',
    account_id: 'account-a',
    agent_ids: ['agent-a'],
    confirmation: 'review-a',
  })
})
it('does not turn a failed first workload lookup into a successful empty state', async () => {
  mock.capacity.mockRejectedValue(new Error('synthetic unavailable'))
  mount(InboxTeamCapacity, {
    team: 'team-a',
    account: 'account-a',
    canWrite: true,
  })
  await settle()
  expect(root.textContent).toContain('inboxCapacity.loadError')
  expect(root.textContent).not.toContain('inboxUX.capacityEmpty')
  expect(root.querySelector('input[type=number]')).toBeNull()
})
it('blocks fractional capacity limits and retains the unsaved value after a failed save', async () => {
  mock.capacity.mockResolvedValue(
    envelope({
      agents: [
        {
          agent_id: 'agent-a',
          name: 'Agent A',
          active: 1,
          max_active: 3,
          available: true,
        },
      ],
    }),
  )
  mock.setCapacity.mockRejectedValue(new Error('synthetic failure'))
  const state = mount(InboxTeamCapacity, {
    team: 'team-a',
    account: 'account-a',
    canWrite: true,
  })
  await settle()
  state.rows[0].max_active = 1.5
  await state.save(state.rows[0])
  expect(mock.setCapacity).not.toHaveBeenCalled()
  await settle()
  expect(
    root.querySelector('input[type=number]')?.getAttribute('aria-invalid'),
  ).toBe('true')
  state.rows[0].max_active = 0
  await state.save(state.rows[0])
  await settle()
  expect(mock.setCapacity).toHaveBeenCalledWith(
    'team-a',
    'account-a',
    'agent-a',
    0,
  )
  expect(state.rows[0].max_active).toBe(0)
  expect(root.textContent).toContain('inboxCapacity.saveError')
  expect(root.textContent).toContain('inboxReview.unsavedLimit')
})

it('saves the authored preset through its native form button',async()=>{
 mock.save.mockResolvedValue(envelope({preset:{id:'saved'}}))
 const state=mount(InboxCapacityPresets,{team:'team-a',account:'account-a',agents:['agent-a']})
 await settle();state.edit();await settle()
 state.name='Reviewed support';state.maximum=4;await settle()
 const form=root.querySelector('form')!
 const save=[...form.querySelectorAll('button')].find(button=>button.textContent?.includes('common.save'))!
 save.click();await settle()
 expect(mock.save).toHaveBeenCalledWith({name:'Reviewed support',max_active:4},undefined)
})
