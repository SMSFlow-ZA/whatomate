// @vitest-environment happy-dom
import { createApp, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { afterEach, expect, it, vi } from 'vitest'
import en from '@/i18n/locales/en.json'
import InboxMacroPicker from './InboxMacroPicker.vue'
const mock = vi.hoisted(() => ({ preview: vi.fn(), execute: vi.fn() }))
vi.mock('@/services/inbox', () => ({
  inboxService: {
    conversation: async () => ({
      data: { data: { case: { id: 'case-a', status: 'open' } } },
    }),
    workflowDefinitions: async () => ({
      data: {
        data: {
          workflows: [
            {
              id: 'macro-a',
              kind: 'macro',
              name: 'Review order details',
              actions: [{ type: 'note', value: 'Internal synthetic note' }],
            },
          ],
        },
      },
    }),
    automationState: async () => ({
      data: { data: { dispatch_available: false } },
    }),
    previewWorkflow: mock.preview,
    executeMacro: mock.execute,
  },
}))
vi.mock('@/components/ui/dialog', async () => {
  const { h } = await import('vue')
  const part = {
    setup:
      (_: unknown, { slots }: any) =>
      () =>
        h('div', slots.default?.()),
  }
  return {
    Dialog: {
      props: ['open'],
      setup:
        (props: any, { slots }: any) =>
        () =>
          props.open ? h('div', slots.default?.()) : null,
    },
    DialogContent: part,
    DialogDescription: part,
    DialogHeader: part,
    DialogTitle: part,
  }
})
vi.mock('vue-router', () => ({ RouterLink: { template: '<a><slot/></a>' } }))
const settle = async () => {
  for (let i = 0; i < 15; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
let app: ReturnType<typeof createApp>, root: HTMLElement
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.clearAllMocks()
})
it('selects and reviews a macro without applying it, and returns to search without a stale confirmation', async () => {
  mock.preview.mockResolvedValue({
    data: {
      data: {
        case_id: 'case-a',
        matches: true,
        actions_eligible: true,
        actions: [{ type: 'note', value: 'Internal synthetic note' }],
        confirmation: 'synthetic-review',
        send_unavailable: false,
        recipient: { name: 'Example customer', phone: '+12025550190' },
        account: 'Demo support',
      },
    },
  })
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () =>
      h(InboxMacroPicker, { account: 'account-a', contact: 'contact-a' }),
  })
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
  app.mount(root)
  root.querySelector('button')!.click()
  await settle()
  const option = root.querySelector<HTMLButtonElement>('.inbox-macro-option')!
  expect(option.textContent).toContain('Review order details')
  option.click()
  await settle()
  expect(mock.preview).toHaveBeenCalledWith('macro-a', 'case-a')
  expect(mock.execute).not.toHaveBeenCalled()
  expect(root.textContent).toContain(en.inboxPresentation.selectedCase)
  expect(root.textContent).toContain('Internal synthetic note')
  const back = [...root.querySelectorAll('button')].find(
    (x) => x.textContent?.trim() === en.inboxPresentation.backToMacros,
  )!
  back.click()
  await settle()
  expect(root.textContent).not.toContain('Internal synthetic note')
  expect(document.activeElement).toBe(root.querySelector('input'))
  expect(mock.execute).not.toHaveBeenCalled()
})
