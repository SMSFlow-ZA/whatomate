// @vitest-environment happy-dom
import { createApp, h, nextTick, reactive } from 'vue'
import { afterEach, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/locales/en.json'
import InboxResponseTargets from './InboxResponseTargets.vue'
import InboxSummary from '@/components/shared/InboxSummary.vue'
import InboxTabs from '@/components/shared/InboxTabs.vue'
import InboxWorkflowPreview from './InboxWorkflowPreview.vue'
const mounts: { app: ReturnType<typeof createApp>; root: HTMLElement }[] = []
async function mount(component: any, props: any) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(component, props) })
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount(root)
  mounts.push({ app, root })
  await nextTick()
  return root
}
afterEach(() => {
  for (const { app, root } of mounts.splice(0)) {
    app.unmount()
    root.remove()
  }
})
it('keeps both urgent and paused target states visible when collapsed, without conflating their clocks', async () => {
  const props = reactive({
    caseId: 'case-a',
    waiting: true,
    sla: {
      first_reply: {
        status: 'breached',
        remaining_seconds: -60,
        deadline: '2026-12-22T08:00:00Z',
        timezone: 'Africa/Johannesburg',
      },
      resolution: {
        status: 'paused',
        remaining_seconds: 600,
        timezone: 'Africa/Johannesburg',
      },
    },
  })
  const root = await mount(InboxResponseTargets, props)
  expect(root.querySelectorAll('.inbox-target-badge')).toHaveLength(2)
  expect(root.textContent).toContain('Breached')
  expect(root.textContent).toContain('Paused')
  expect(root.querySelector('time')).toBeNull()
  root.querySelector('button')!.click()
  await nextTick()
  expect(root.querySelector('button')!.getAttribute('aria-expanded')).toBe(
    'true',
  )
  expect(root.querySelector('time')!.getAttribute('datetime')).toBe(
    '2026-12-22T08:00:00Z',
  )
  expect(root.textContent).toContain('Africa/Johannesburg')
  expect(root.textContent).toContain(en.inboxPresentation.resolutionPaused)
  expect(root.textContent).toContain(en.inboxPresentation.waitingClocks)
  props.caseId = 'case-b'
  await nextTick()
  expect(root.querySelector('button')!.getAttribute('aria-expanded')).toBe(
    'false',
  )
})
it('uses semantic summary colors only for nonzero values and provides no filtering controls', async () => {
  const props = reactive({
    label: 'Targets',
    items: [
      { key: 'breached', label: 'Breached', count: 0, tone: 'danger' },
      { key: 'met', label: 'Met', count: 2, tone: 'success' },
    ],
  })
  const root = await mount(InboxSummary, props)
  expect(root.querySelector('[data-tone="danger"]')).toBeNull()
  expect(root.querySelector('[data-tone="success"]')!.textContent).toContain(
    '2',
  )
  expect(root.querySelector('button,a,input')).toBeNull()
  props.items[0]!.count = 1
  await nextTick()
  expect(root.querySelector('[data-tone="danger"]')).not.toBeNull()
})
it('preserves the same section and available options across responsive navigation controls', async () => {
  const props = reactive({
    modelValue: 'rules',
    responsive: true,
    label: 'Workflow sections',
    items: [
      { value: 'rules', label: 'Rules' },
      { value: 'macros', label: 'Macros' },
      { value: 'history', label: 'History' },
    ],
    'onUpdate:modelValue': (value: string) => {
      props.modelValue = value
    },
  })
  const root = await mount(InboxTabs, props)
  const select = root.querySelector('select')!
  select.value = 'history'
  select.dispatchEvent(new Event('change'))
  await nextTick()
  expect(props.modelValue).toBe('history')
  expect(root.querySelector('[aria-selected="true"]')!.textContent).toContain(
    'History',
  )
  expect([...select.options].map((x) => x.value)).toEqual([
    'rules',
    'macros',
    'history',
  ])
  expect(root.textContent).not.toContain('Integrations')
})
it('labels a note-only preflight as a selected case and a prediction, never a completed send', async () => {
  const root = await mount(InboxWorkflowPreview, {
    preview: {
      matches: true,
      actions_eligible: true,
      confirmation: 'synthetic',
      actions: [{ type: 'note', value: '<img src=x>Private note' }],
      recipient: { name: 'Synthetic customer', phone: '+12025550190' },
      account: 'Support',
      case_id: 'case-a',
      send_unavailable: false,
    },
  })
  expect(root.textContent).toContain(en.inboxPresentation.selectedCase)
  expect(root.textContent).toContain(en.inboxPresentation.predictedReady)
  expect(root.textContent).toContain(en.inboxPresentation.internalNote)
  expect(root.textContent).not.toContain(en.inboxRules.recipient)
  expect(root.querySelector('img')).toBeNull()
})
it('keeps exact customer-facing intent visible when dispatch is blocked', async () => {
  const root = await mount(InboxWorkflowPreview, {
    preview: {
      matches: true,
      actions_eligible: false,
      confirmation: '',
      actions: [{ type: 'send_text', value: 'Synthetic reply' }],
      recipient: { name: 'Synthetic customer', phone: '+12025550190' },
      account: 'Inbox B',
      send_unavailable: true,
      send_unavailable_reason: 'unavailable',
      reply: { text: 'Synthetic reply' },
    },
  })
  expect(root.textContent).toContain(en.inboxRules.recipient)
  expect(root.textContent).toContain('Inbox B')
  expect(root.textContent).toContain('+12025550190')
  expect(root.textContent).toContain('Synthetic reply')
  expect(root.textContent).toContain(en.inboxPresentation.predictedBlocked)
})

it('does not show a ready indicator for a reply when installation dispatch is held', async () => {
  const root = await mount(InboxWorkflowPreview, {
    sendingHeld: true,
    preview: {
      matches: true,
      actions_eligible: true,
      confirmation: 'synthetic',
      actions: [{ type: 'send_text', value: 'Synthetic reply' }],
      recipient: { name: 'Synthetic customer', phone: '+12025550190' },
      account: 'Demo support',
      send_unavailable: false,
      reply: { text: 'Synthetic reply' },
    },
  })
  expect(root.textContent).toContain(en.inboxPresentation.predictedBlocked)
  expect(root.textContent).not.toContain(en.inboxPresentation.predictedReady)
  expect(root.textContent).toContain('Synthetic reply')
})
