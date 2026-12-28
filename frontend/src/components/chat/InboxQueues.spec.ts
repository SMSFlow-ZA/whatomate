// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import InboxQueues from './InboxQueues.vue'
import type {
  InboxFilters,
  InboxQueueDiscovery,
  QueueCase,
  SavedInboxView,
} from '@/services/inbox'
import type { useInboxQueuePage } from '@/composables/useInboxQueuePage'

const mocks = vi.hoisted(() => ({
  queue: vi.fn(),
  teams: vi.fn(),
  views: vi.fn(),
  fields: vi.fn(),
  accounts: vi.fn().mockResolvedValue({ data: { data: { accounts: [] } } }),
  saveView: vi.fn(),
  bulk: vi.fn(),
  permission: vi.fn(() => true),
  users: vi.fn().mockResolvedValue({ data: { data: { users: [] } } }),
  tags: vi.fn().mockResolvedValue({ data: { data: { tags: [] } } }),
}))
vi.mock('@/services/inbox', () => ({
  inboxService: {
    queue: mocks.queue,
    views: mocks.views,
    fieldDefinitions: mocks.fields,
    saveView: mocks.saveView,
    bulk: mocks.bulk,
  },
}))

it('isolates saved-view drafts and detaches its scope when the team changes', async () => {
  const view = {
    id: 'shared-view',
    name: 'Team view',
    team_id: 'team-a',
    filters: {
      predicates: [{ field: 'priority', operator: 'eq', value: 'high' }],
    },
  }
  mocks.queue.mockResolvedValue({
    data: { data: { cases: [], has_more: false } },
  })
  mocks.views.mockResolvedValue({ data: { data: { views: [view] } } })
  mocks.fields.mockResolvedValue({ data: { data: { definitions: [] } } })
  mocks.teams.mockResolvedValue({ teams: [{ id: 'team-a', name: 'Team A' }] })
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(InboxQueues, { active: true }) })
  const vm = app.mount(root)
  const state = (
    vm.$.subTree.component as unknown as {
      setupState: {
        activeView: string
        filters: { team_id?: string; predicates?: unknown[] }
        chooseView: () => void
        changeTeam: () => void
      }
    }
  ).setupState
  const settle = async () => {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  try {
    await settle()
    state.activeView = view.id
    state.chooseView()
    expect(state.filters.team_id).toBe('team-a')
    state.filters.predicates!.splice(0, 1)
    expect(view.filters.predicates).toHaveLength(1)
    state.chooseView()
    expect(state.filters.predicates).toHaveLength(1)
    state.filters.team_id = undefined
    state.changeTeam()
    await settle()
    expect(state.activeView).toBe('')
    expect(mocks.queue.mock.lastCall![3]).toBeUndefined()
  } finally {
    app.unmount()
    root.remove()
  }
})
vi.mock('@/services/api', () => ({
  accountsService: {
    list: mocks.accounts,
  },
  usersService: {
    list: mocks.users,
  },
  tagsService: {
    list: mocks.tags,
  },
}))
vi.mock('@/stores/teams', () => ({
  useTeamsStore: () => ({ fetchTeams: mocks.teams }),
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ hasPermission: mocks.permission }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('./InboxFieldMatchers.vue', () => ({
  default: { render: () => null },
}))
vi.mock('./InboxSLAIndicators.vue', () => ({
  default: { render: () => null },
}))

afterEach(() => {
  for (const cleanup of discoveryCleanups.splice(0)) cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  mocks.permission.mockImplementation(() => true)
})

it('does not request unavailable optional filter directories for restricted agents', async () => {
  discoveryDefaults()
  mocks.permission.mockImplementation(
    (...args: unknown[]) => !['users', 'tags'].includes(String(args[0])),
  )
  const { root, close } = await discoveryHarness()
  try {
    expect(mocks.users).not.toHaveBeenCalled()
    expect(mocks.tags).not.toHaveBeenCalled()
    expect(root.textContent).not.toContain('inboxQuality.lookupError')
    expect(root.querySelector('[role="alert"]')).toBeNull()
  } finally {
    close()
  }
})

const discoveryCleanups: (() => void)[] = []
type DiscoveryQueueState = {
  filters: InboxFilters
  discovery: InboxQueueDiscovery
  activeView: string
  navigationReset: boolean
  views: SavedInboxView[]
  viewsOpen: boolean
  accounts: { id: string; name: string }[]
  rows: QueueCase[]
  viewName: string
  selected: string[]
  saving: boolean
  chooseView: () => void
  refresh: () => Promise<void>
  refreshFromStart: () => Promise<void>
  saveView: () => Promise<void>
  pager: ReturnType<typeof useInboxQueuePage>
  reviewing: boolean
  resultsOpen: boolean
  results: Record<string, string>
  resultRows: Record<string, QueueCase>
  displayRows: QueueCase[]
  action: 'resolve' | 'assign' | 'tag'
  actionValue: string
  viewTeam: string
  viewVisibility: string
  editingView: boolean
  editView: () => void
  newView: () => void
  selectPage: () => void
  clearFilters: () => void
  applyBulk: () => Promise<void>
  reviewBulk: (action: 'resolve' | 'assign' | 'tag') => void
  removeFilter: (entry: { key: 'status'; value: string; label: string }) => void
}
async function settleDiscovery() {
  for (let i = 0; i < 16; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
async function discoveryHarness(
  context = ref('discovery-user:org-a'),
  caseUpdate = ref<QueueCase>(),
) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(InboxQueues, {
        active: true,
        contextKey: context.value,
        caseUpdate: caseUpdate.value,
      }),
  })
  const vm = app.mount(root)
  const state = (
    vm.$.subTree.component as unknown as { setupState: DiscoveryQueueState }
  ).setupState
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    app.unmount()
    root.remove()
    localStorage.removeItem('inbox-navigation:discovery-user:org-a')
    localStorage.removeItem('inbox-navigation:discovery-user:org-b')
  }
  discoveryCleanups.push(close)
  await settleDiscovery()
  return { root, state, context, close }
}
function discoveryDefaults() {
  mocks.queue
    .mockReset()
    .mockResolvedValue({ data: { data: { cases: [], has_more: false } } })
  mocks.views.mockReset().mockResolvedValue({ data: { data: { views: [] } } })
  mocks.accounts.mockReset().mockResolvedValue({
    data: {
      data: { accounts: [{ id: 'account-a', name: 'Synthetic inbox A' }] },
    },
  })
  mocks.fields.mockResolvedValue({ data: { data: { definitions: [] } } })
  mocks.teams.mockResolvedValue({ teams: [] })
}
it('keeps the selected queue and ordering when clearing individual or all criteria', async () => {
  discoveryDefaults()
  const f = await discoveryHarness()
  f.state.filters = {
    queue: 'unassigned',
    account_id: 'account-a',
    status: 'open',
    priority: 'high',
  }
  f.state.discovery = {
    order: 'oldest',
    timezone: 'UTC',
    opened_from: '2026-11-01T00:00:00Z',
  }
  await settleDiscovery()
  f.state.removeFilter({ key: 'status', value: 'open', label: 'Open' })
  await settleDiscovery()
  expect(f.state.filters).toMatchObject({
    queue: 'unassigned',
    account_id: 'account-a',
    priority: 'high',
  })
  expect(f.state.discovery.order).toBe('oldest')
  f.state.clearFilters()
  await settleDiscovery()
  expect(f.state.filters).toEqual({ tags: [], queue: 'unassigned' })
  expect(f.state.discovery).toEqual({ order: 'oldest' })
})
it('persists sort and exact dates within their viewer context and ignores malformed saved discovery', async () => {
  discoveryDefaults()
  const key = 'inbox-navigation:discovery-user:org-a'
  localStorage.setItem(
    key,
    JSON.stringify({
      filters: { queue: 'mine', account_id: 'account-a' },
      discovery: {
        order: 'oldest',
        timezone: 'UTC',
        opened_from: '2026-11-01T00:00:00.000001Z',
      },
      view: '',
    }),
  )
  const f = await discoveryHarness()
  expect(mocks.queue.mock.lastCall![4]).toMatchObject({
    order: 'oldest',
    opened_from: '2026-11-01T00:00:00.000001Z',
  })
  f.state.discovery.order = 'newest'
  await settleDiscovery()
  expect(JSON.parse(localStorage.getItem(key)!).discovery.order).toBe('newest')
  localStorage.setItem(
    'inbox-navigation:discovery-user:org-b',
    JSON.stringify({
      discovery: { order: 'unsupported' },
      view: 'invalid-view',
    }),
  )
  f.context.value = 'discovery-user:org-b'
  await settleDiscovery()
  expect(f.state.discovery).toEqual({ order: 'priority_waiting' })
  expect(f.state.activeView).toBe('')
  expect(f.state.navigationReset).toBe(true)
  expect(mocks.queue.mock.lastCall![0]).toMatchObject({ queue: 'mine' })
})
it('deep-copies saved discovery and restores the legacy default when switching views', async () => {
  discoveryDefaults()
  const saved = {
    id: 'saved',
    name: 'Saved order',
    filters: { queue: 'mine' },
    discovery: {
      order: 'oldest',
      timezone: 'UTC',
      opened_from: '2026-11-01T00:00:00Z',
    },
  }
  mocks.views.mockResolvedValue({
    data: {
      data: {
        views: [
          saved,
          { id: 'legacy', name: 'Legacy view', filters: { queue: 'mine' } },
        ],
      },
    },
  })
  const f = await discoveryHarness()
  f.state.activeView = 'saved'
  f.state.chooseView()
  await settleDiscovery()
  f.state.discovery.order = 'newest'
  expect(saved.discovery.order).toBe('oldest')
  f.state.activeView = 'legacy'
  f.state.chooseView()
  await settleDiscovery()
  expect(f.state.discovery).toEqual({ order: 'priority_waiting' })
})
it('holds background movement while selecting and offers explicit first-page refresh for changed results', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  discoveryDefaults()
  const row = {
    id: 'one',
    contact_id: 'contact-one',
    contact_name: 'Visible synthetic enquiry',
    account_id: 'account-a',
    account_name: 'Synthetic inbox A',
    status: 'open',
    priority: 'normal',
    version: 1,
  }
  mocks.queue
    .mockResolvedValueOnce({
      data: { data: { cases: [row], counts: { all: 1 }, has_more: false } },
    })
    .mockResolvedValue({
      data: {
        data: {
          cases: [{ ...row, id: 'two', contact_name: 'New synthetic enquiry' }],
          counts: { all: 2 },
          has_more: false,
        },
      },
    })
  const f = await discoveryHarness()
  f.state.selected = ['one']
  await settleDiscovery()
  await vi.advanceTimersByTimeAsync(20000)
  expect(mocks.queue).toHaveBeenCalledTimes(1)
  f.state.selected = []
  await vi.advanceTimersByTimeAsync(20000)
  await settleDiscovery()
  expect(f.state.rows[0].id).toBe('one')
  expect(f.state.pager.changed.value).toBe(true)
  await f.state.refreshFromStart()
  await settleDiscovery()
  expect(f.state.rows[0].id).toBe('two')
  expect(f.state.pager.changed.value).toBe(false)
  expect(document.activeElement).toBe(
    f.root.querySelector('[data-queue-refresh]'),
  )
})
it('retains recoverable rows and restores queue focus after Retry succeeds', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  discoveryDefaults()
  const row = {
    id: 'retained',
    contact_id: 'contact-a',
    contact_name: 'Retained enquiry',
    account_id: 'account-a',
    account_name: 'Synthetic inbox A',
    status: 'open',
    priority: 'normal',
    version: 1,
  }
  const page = { data: { data: { cases: [row], has_more: false } } }
  mocks.queue
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce({ response: { status: 503 } })
    .mockResolvedValue(page)
  const f = await discoveryHarness()
  await f.state.refresh()
  await settleDiscovery()
  expect(f.state.rows[0]?.id).toBe('retained')
  f.state.pager.changed.value = true
  await settleDiscovery()
  expect(f.root.querySelector('[data-queue-refresh-notice]')).toBeNull()
  const retry = f.root.querySelector<HTMLButtonElement>(
    '.inbox-queue-load-error button',
  )!
  expect(retry).not.toBeNull()
  retry.click()
  await settleDiscovery()
  expect(f.root.querySelector('.inbox-queue-load-error')).toBeNull()
  expect(document.activeElement).toBe(
    f.root.querySelector('[data-queue-refresh]'),
  )
})
it('discards old lookup and saved-view responses after a context switch', async () => {
  discoveryDefaults()
  let oldViews!: (value: unknown) => void,
    oldAccounts!: (value: unknown) => void
  mocks.views
    .mockReturnValueOnce(
      new Promise((resolve) => {
        oldViews = resolve
      }),
    )
    .mockResolvedValue({
      data: {
        data: {
          views: [
            { id: 'new-view', name: 'Current permitted view', filters: {} },
          ],
        },
      },
    })
  mocks.accounts
    .mockReturnValueOnce(
      new Promise((resolve) => {
        oldAccounts = resolve
      }),
    )
    .mockResolvedValue({
      data: {
        data: {
          accounts: [{ id: 'new-account', name: 'Current permitted inbox' }],
        },
      },
    })
  const f = await discoveryHarness()
  f.context.value = 'discovery-user:org-b'
  await settleDiscovery()
  oldViews({
    data: {
      data: {
        views: [{ id: 'old-view', name: 'Old private view', filters: {} }],
      },
    },
  })
  oldAccounts({
    data: {
      data: { accounts: [{ id: 'old-account', name: 'Old private inbox' }] },
    },
  })
  await settleDiscovery()
  expect(f.state.views.map((v) => v.name)).toEqual(['Current permitted view'])
  expect(f.state.accounts.map((v) => v.name)).toEqual([
    'Current permitted inbox',
  ])
  expect(f.root.textContent).not.toContain('Old private')
})
it('does not select a newly saved view in a different context after a late acknowledgement', async () => {
  discoveryDefaults()
  let acknowledge!: (value: unknown) => void
  mocks.saveView.mockReturnValueOnce(
    new Promise((resolve) => {
      acknowledge = resolve
    }),
  )
  const f = await discoveryHarness()
  f.state.viewName = 'Owned old view'
  const saving = f.state.saveView()
  f.context.value = 'discovery-user:org-b'
  await settleDiscovery()
  acknowledge({
    data: {
      data: {
        view: {
          id: 'old-view',
          filters: { account_id: 'old-account' },
          discovery: { order: 'oldest' },
        },
      },
    },
  })
  await saving
  await settleDiscovery()
  expect(f.state.activeView).toBe('')
  expect(f.state.filters).toMatchObject({ queue: 'mine' })
  expect(f.state.saving).toBe(false)
})
it('clears old queue and cached lookup material after confirmed queue access loss', async () => {
  discoveryDefaults()
  const row = {
    id: 'one',
    contact_id: 'contact-one',
    contact_name: 'Previously permitted enquiry',
    account_id: 'account-a',
    account_name: 'Synthetic inbox A',
    status: 'open',
    priority: 'normal',
    version: 1,
  }
  mocks.queue
    .mockResolvedValueOnce({
      data: { data: { cases: [row], has_more: false } },
    })
    .mockRejectedValue({ response: { status: 403 } })
  const f = await discoveryHarness()
  await f.state.refresh()
  await settleDiscovery()
  expect(f.state.rows).toEqual([])
  expect(f.state.accounts).toEqual([])
  expect(f.state.views).toEqual([])
  expect(f.root.textContent).not.toContain('Previously permitted enquiry')
  expect(f.state.pager.denied.value).toBe(true)
})

it('ignores a late saved-view acknowledgement after the queue is unmounted', async () => {
  discoveryDefaults()
  let acknowledge!: (value: unknown) => void
  mocks.saveView.mockReturnValueOnce(
    new Promise((resolve) => {
      acknowledge = resolve
    }),
  )
  const f = await discoveryHarness()
  f.state.viewName = 'Unmounted draft'
  const saving = f.state.saveView()
  const calls = mocks.views.mock.calls.length
  f.close()
  acknowledge({
    data: {
      data: {
        view: { id: 'late-view', filters: {}, discovery: { order: 'oldest' } },
      },
    },
  })
  await saving
  await settleDiscovery()
  expect(mocks.views).toHaveBeenCalledTimes(calls)
  expect(f.state.activeView).toBe('')
})

it('polls only the active queue and surfaces recoverable lookup failures', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  mocks.queue.mockResolvedValue({
    data: { data: { cases: [], has_more: false } },
  })
  mocks.views.mockResolvedValue({ data: { data: { views: [] } } })
  mocks.teams
    .mockRejectedValueOnce(new Error('synthetic lookup outage'))
    .mockResolvedValue({ teams: [] })
  const active = ref(false)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(InboxQueues, { active: active.value }),
  })
  app.mount(root)
  const settle = async () => {
    for (let i = 0; i < 8; i++) await nextTick()
  }
  try {
    await settle()
    await vi.advanceTimersByTimeAsync(40_000)
    expect(mocks.queue).not.toHaveBeenCalled()
    expect(mocks.teams).not.toHaveBeenCalled()
    active.value = true
    await settle()
    expect(mocks.queue).toHaveBeenCalledTimes(1)
    expect(root.querySelector('[role=alert]')).not.toBeNull()
    root.querySelector<HTMLButtonElement>('[role=alert] button')!.click()
    await settle()
    expect(root.querySelector('[role=alert]')).toBeNull()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(mocks.queue).toHaveBeenCalledTimes(2)
    active.value = false
    await settle()
    await vi.advanceTimersByTimeAsync(40_000)
    expect(mocks.queue).toHaveBeenCalledTimes(2)
    active.value = true
    await settle()
    expect(mocks.queue).toHaveBeenCalledTimes(3)
  } finally {
    app.unmount()
    root.remove()
  }
  await vi.advanceTimersByTimeAsync(40_000)
  expect(mocks.queue).toHaveBeenCalledTimes(3)
})

it('marks only the selected account thread as current for a shared contact', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  mocks.teams.mockResolvedValue({ teams: [] })
  mocks.views.mockResolvedValue({ data: { data: { views: [] } } })
  mocks.queue.mockResolvedValue({
    data: {
      data: {
        cases: [
          {
            id: 'case-support',
            contact_id: 'same-contact',
            contact_name: 'Example customer',
            account_id: 'support',
            account_name: 'Support inbox',
            status: 'open',
            priority: 'normal',
            version: 1,
          },
          {
            id: 'case-sales',
            contact_id: 'same-contact',
            contact_name: 'Example customer',
            account_id: 'sales',
            account_name: 'Sales inbox',
            status: 'open',
            priority: 'normal',
            version: 1,
          },
        ],
        has_more: false,
      },
    },
  })
  const account = ref('support')
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(InboxQueues, {
        active: true,
        selectedContact: 'same-contact',
        selectedAccount: account.value,
      }),
  })
  app.mount(root)
  try {
    for (let i = 0; i < 8; i++) await nextTick()
    expect(root.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(root.querySelector('[aria-current="page"]')?.textContent).toContain(
      'Support inbox',
    )
    account.value = 'sales'
    await nextTick()
    expect(root.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(root.querySelector('[aria-current="page"]')?.textContent).toContain(
      'Sales inbox',
    )
  } finally {
    app.unmount()
    root.remove()
  }
})

it('restores saved queue filters only within the same user and organization context', async () => {
  const key = 'inbox-navigation:quality-user:org-a'
  localStorage.setItem(
    key,
    JSON.stringify({
      filters: { queue: 'follow_ups', priority: 'high' },
      view: '',
    }),
  )
  mocks.queue.mockResolvedValue({
    data: { data: { cases: [], has_more: false } },
  })
  mocks.views.mockResolvedValue({ data: { data: { views: [] } } })
  mocks.teams.mockResolvedValue({ teams: [] })
  const context = ref('quality-user:org-a'),
    root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(InboxQueues, { active: true, contextKey: context.value }),
  })
  app.mount(root)
  try {
    for (let i = 0; i < 15; i++) {
      await Promise.resolve()
      await nextTick()
    }
    expect(mocks.queue.mock.calls[0]![0]).toMatchObject({
      queue: 'follow_ups',
      priority: 'high',
    })
    context.value = 'quality-user:org-b'
    for (let i = 0; i < 15; i++) {
      await Promise.resolve()
      await nextTick()
    }
    expect(mocks.queue.mock.lastCall![0]).toMatchObject({ queue: 'mine' })
    expect(mocks.queue.mock.lastCall![0].priority).toBeUndefined()
  } finally {
    app.unmount()
    root.remove()
    localStorage.removeItem(key)
    localStorage.removeItem('inbox-navigation:quality-user:org-b')
  }
})

function reviewRow(id: string, account_id = 'account-a'): QueueCase {
  return {
    id,
    account_id,
    account_name: 'Synthetic inbox',
    contact_id: 'contact-' + id,
    contact_name: 'Synthetic ' + id,
    status: 'open',
    priority: 'normal',
    version: 1,
  }
}
function reviewDefaults(rows = [reviewRow('a'), reviewRow('b')]) {
  discoveryDefaults()
  mocks.bulk.mockReset()
  mocks.queue.mockResolvedValue({
    data: {
      data: {
        cases: rows,
        has_more: true,
        next_cursor: 'next-page',
        queue_revision: 'revision-a',
      },
    },
  })
}
it('reflects a saved status for the matching case without repaging or touching another account', async () => {
  const first = reviewRow('a'),
    second = { ...reviewRow('b', 'account-b'), contact_id: first.contact_id }
  reviewDefaults([first, second])
  const update = ref<QueueCase>(),
    f = await discoveryHarness(undefined, update)
  update.value = { ...first, status: 'resolved', version: 2 }
  await settleDiscovery()
  expect(f.state.displayRows.map((row) => row.status)).toEqual([
    'resolved',
    'open',
  ])
  expect(f.state.rows[0].status).toBe('open')
  expect(f.state.pager.position.value).toBe(0)
  expect(f.state.pager.changed.value).toBe(true)
})
it('retains resolved row facts after another case starts without moving the page', async () => {
  const row = reviewRow('a')
  reviewDefaults([row])
  const update = ref<QueueCase>(),
    f = await discoveryHarness(undefined, update)
  update.value = { ...row, status: 'resolved', version: 2 }
  await settleDiscovery()
  update.value = { ...row, id: 'new-case', status: 'open', version: 1 }
  await settleDiscovery()
  expect(f.state.displayRows[0].status).toBe('resolved')
  expect(f.state.displayRows[0].id).toBe('a')
  f.state.selectPage()
  await settleDiscovery()
  expect(f.state.selected).toEqual([])
  expect(f.state.rows[0].status).toBe('open')
  expect(f.state.pager.position.value).toBe(0)
  update.value = { ...row, status: 'pending', version: 1 }
  await settleDiscovery()
  expect(f.state.displayRows[0].status).toBe('resolved')
})
it('selects eligible cases on this page only and shows individual partial-success outcomes', async () => {
  reviewDefaults([
    reviewRow('a'),
    reviewRow('b'),
    { ...reviewRow('closed'), status: 'resolved' },
  ])
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  expect(f.state.selected).toEqual(['a', 'b'])
  f.state.reviewBulk('resolve')
  await settleDiscovery()
  expect(f.state.reviewing).toBe(true)
  mocks.bulk.mockResolvedValue({
    data: {
      data: {
        results: [
          { id: 'a', result: 'updated' },
          { id: 'b', result: 'required_fields' },
        ],
      },
    },
  })
  await f.state.applyBulk()
  await settleDiscovery()
  expect(mocks.bulk).toHaveBeenCalledExactlyOnceWith(
    'resolve',
    [
      { id: 'a', version: 1 },
      { id: 'b', version: 1 },
    ],
    '',
    undefined,
  )
  expect(f.state.results).toEqual({ a: 'updated', b: 'required_fields' })
  expect(f.state.resultsOpen).toBe(true)
  expect(f.state.selected).toEqual([])
  const dialog = document.querySelector('[role=dialog]')!
  expect(dialog.textContent).toContain('inboxRefinement.bulkPartial')
  expect(dialog.textContent).toContain('inboxQueue.result.required_fields')
  expect(
    [...dialog.querySelectorAll('button')].some((button) =>
      /retry all/i.test(button.textContent ?? ''),
    ),
  ).toBe(false)
  await f.state.applyBulk()
  expect(mocks.bulk).toHaveBeenCalledTimes(1)
})
it('treats omitted results as unconfirmed instead of claiming full success', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  mocks.bulk.mockResolvedValue({
    data: { data: { results: [{ id: 'a', result: 'updated' }] } },
  })
  await f.state.applyBulk()
  await settleDiscovery()
  expect(f.state.results).toEqual({ a: 'updated', b: 'unconfirmed' })
  expect(document.querySelector('[role=dialog]')?.textContent).toContain(
    'inboxRefinement.unconfirmedResult',
  )
})
it('opens the bulk menu with the keyboard and requires a separate action review', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  const trigger = [
    ...f.root.querySelectorAll<HTMLButtonElement>('button'),
  ].find((button) =>
    button.textContent?.includes('inboxRefinement.bulkActions'),
  )!
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
  )
  await settleDiscovery()
  expect(document.querySelector('[role=menu]')).not.toBeNull()
  expect(mocks.bulk).not.toHaveBeenCalled()
})
it('holds uncertain network outcomes for case review and does not replay the batch', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  mocks.bulk.mockRejectedValue(new Error('synthetic connection loss'))
  await f.state.applyBulk()
  await settleDiscovery()
  expect(f.state.results).toEqual({ a: 'unconfirmed', b: 'unconfirmed' })
  expect(f.state.resultsOpen).toBe(true)
  expect(f.state.selected).toEqual([])
  await f.state.applyBulk()
  expect(mocks.bulk).toHaveBeenCalledTimes(1)
})
it('erases private batch metadata when bulk access is revoked', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  mocks.bulk.mockRejectedValue({
    isAxiosError: true,
    response: { status: 403 },
  })
  await f.state.applyBulk()
  await settleDiscovery()
  expect(f.state.rows).toEqual([])
  expect(f.state.resultRows).toEqual({})
  expect(f.state.resultsOpen).toBe(false)
  expect(f.root.textContent).not.toContain('Synthetic a')
})
it('rejects a completed bulk response from a previous workspace context', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.selectPage()
  await settleDiscovery()
  let finish!: (value: unknown) => void
  mocks.bulk.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const pending = f.state.applyBulk()
  f.context.value = 'discovery-user:org-b'
  await settleDiscovery()
  finish({ data: { data: { results: [{ id: 'a', result: 'updated' }] } } })
  await pending
  await settleDiscovery()
  expect(f.state.resultRows).toEqual({})
  expect(f.state.resultsOpen).toBe(false)
})
it('does not expose saved-view management actions without their returned capabilities', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  f.state.views = [
    {
      id: 'restricted-view',
      owner_id: 'other',
      name: 'A long visible shared view name',
      team_id: 'team-a',
      filters: { queue: 'mine' },
      capabilities: { edit: false, remove: false, share: false },
    },
  ]
  f.state.activeView = 'restricted-view'
  f.state.viewsOpen = true
  await settleDiscovery()
  const actions = () =>
    [...document.body.querySelectorAll('button')].map((button) =>
      button.textContent?.trim(),
    )
  expect(actions()).not.toContain('common.edit')
  expect(actions()).not.toContain('inboxQueue.deleteView')
  f.state.views[0]!.capabilities!.edit = true
  await settleDiscovery()
  expect(actions()).toContain('common.edit')
  expect(actions()).not.toContain('inboxQueue.deleteView')
})
it('defaults new views to Personal and preserves the team when editing an existing view', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  expect(f.state.viewVisibility).toBe('personal')
  f.state.views = [
    {
      id: 'team-view',
      owner_id: 'viewer',
      name: 'Shared scope',
      team_id: 'team-a',
      filters: { queue: 'mine' },
      capabilities: { edit: true, remove: false, share: false },
    },
  ]
  f.state.activeView = 'team-view'
  f.state.chooseView()
  f.state.editView()
  expect(f.state.viewTeam).toBe('team-a')
  expect(f.state.editingView).toBe(true)
  f.state.newView()
  expect(f.state.viewTeam).toBe('')
  expect(f.state.viewVisibility).toBe('personal')
  expect(f.state.editingView).toBe(false)
})
it('removes a quick filter without weakening fixed scopes or changing Any predicates', async () => {
  reviewDefaults()
  const f = await discoveryHarness()
  const predicates: NonNullable<InboxFilters['predicates']> = [
    { field: 'priority', operator: 'eq', value: 'high' },
    { field: 'status', operator: 'eq', value: 'pending' },
  ]
  f.state.filters = {
    queue: 'mine',
    account_id: 'account-a',
    team_id: 'team-a',
    status: 'open',
    match: 'any',
    predicates,
  }
  await settleDiscovery()
  f.state.removeFilter({ key: 'status', value: 'open', label: 'Open' })
  expect(f.state.filters).toMatchObject({
    account_id: 'account-a',
    team_id: 'team-a',
    match: 'any',
    predicates,
  })
  expect(f.state.filters.status).toBeUndefined()
})
it('prevents programmatic bulk execution for a read-only agent', async () => {
  reviewDefaults()
  mocks.permission.mockImplementation(() => false)
  const f = await discoveryHarness()
  f.state.selected = ['a']
  await settleDiscovery()
  await f.state.applyBulk()
  expect(mocks.bulk).not.toHaveBeenCalled()
})
