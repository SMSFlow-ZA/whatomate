// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { afterEach, expect, it } from 'vitest'
import en from '@/i18n/locales/en.json'
import InboxLiveStatus from './InboxLiveStatus.vue'
import InboxRefreshStatus from './InboxRefreshStatus.vue'
import InboxChangesWaiting from './InboxChangesWaiting.vue'
import InboxCapacityUsage from '@/components/chat/InboxCapacityUsage.vue'

const mounts: { app: ReturnType<typeof createApp>; root: HTMLElement }[] = []
function mount(component: any, props: Record<string, unknown>) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(component, props)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount(root)
  mounts.push({ app, root })
  return { root, app }
}
afterEach(() => {
  for (const { app, root } of mounts.splice(0)) {
    app.unmount()
    root.remove()
  }
})
it('keeps connection state and deferred changes distinct and prioritises access loss', async () => {
  const { root } = mount(InboxLiveStatus, {
    state: 'live',
    pending: true,
    compact: true,
  })
  expect(root.textContent).toContain('Live updates')
  expect(root.textContent).toContain('Changes waiting')
  expect(root.querySelector('[role=status]')).toBeTruthy()
  const denied = mount(InboxLiveStatus, { state: 'denied', pending: true }).root
  expect(denied.textContent).toContain('Access changed')
  expect(denied.textContent).not.toContain('Changes waiting')
  await nextTick()
})
it('keeps the last successful read separate from connection state without timestamp announcements', () => {
  const { root } = mount(InboxRefreshStatus, {
    state: 'connecting',
    updated: '09:09:48',
    failed: true,
  })
  expect(root.textContent).toContain('Connecting updates')
  expect(root.textContent).toContain(
    en.inboxReview.lastAvailableAt.replace('{time}', '09:09:48'),
  )
  expect(
    root.querySelector('.inbox-refresh-time')?.getAttribute('role'),
  ).toBeNull()
  expect(root.querySelectorAll('button')).toHaveLength(1)
})
it('gives a finish-or-cancel instruction without claiming an unsaved edit was saved', () => {
  const { root } = mount(InboxChangesWaiting, {})
  expect(root.textContent).toContain(
    'Your current edits are protected. Finish or cancel your edit before refreshing.',
  )
  expect(root.querySelector('[role=status]')).toBeTruthy()
})
it('uses no percentage meter for unlimited capacity and an empty finite meter at zero', () => {
  const unlimited = mount(InboxCapacityUsage, { active: 4, maximum: 0 }).root
  expect(unlimited.textContent).toContain('Unlimited')
  expect(unlimited.querySelector('[role=meter]')).toBeNull()
  const empty = mount(InboxCapacityUsage, { active: 0, maximum: 4 }).root
  expect(
    empty.querySelector('[role=meter]')?.getAttribute('aria-valuenow'),
  ).toBe('0')
  expect(
    (empty.querySelector('[role=meter] > span') as HTMLElement).style.width,
  ).toBe('0%')
})
