// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '@/i18n/locales/en.json'
import InboxSLAHistory from './InboxSLAHistory.vue'

const mock = vi.hoisted(() => ({ history: vi.fn() }))
vi.mock('@/services/inbox', () => ({
  inboxService: { slaHistory: mock.history },
}))
let app: ReturnType<typeof createApp> | undefined
let root: HTMLElement | undefined
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.clearAllMocks()
})

it.each([
  [0, 0, '0 minutes', '0 minutes'],
  [1, 1, '1 minute', '1 minute'],
  [1, 60, '1 minute', '1 minute'],
  [2, 61, '2 minutes', '2 minutes'],
  [30, 600, '30 minutes', '10 minutes'],
])(
  'labels configured %i minutes and elapsed %i seconds correctly',
  async (budget, seconds, configured, elapsed) => {
    mock.history.mockResolvedValue({
      data: {
        data: {
          results: [
            {
              id: 'cycle-a',
              case_id: 'case-a',
              contact_id: 'contact-a',
              account_id: 'account-a',
              account_name: 'Synthetic support',
              contact_name: 'Synthetic customer',
              kind: 'first_reply',
              completed_at: '2026-12-22T06:00:00Z',
              budget_minutes: budget,
              working_seconds: seconds,
              policy_id: 'policy-a',
              outcome: 'met',
            },
          ],
          summary: { total: 1, met: 1, breached: 0, unanswered: 0, legacy: 0 },
          has_more: false,
        },
      },
    })
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(InboxSLAHistory)
    app.component(
      'RouterLink',
      defineComponent({
        setup:
          (_, { slots }) =>
          () =>
            h('a', slots.default?.()),
      }),
    )
    app.use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
    app.mount(root)
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
    const values = [...root.querySelectorAll('dl dt')].map((dt) => [
      dt.textContent?.trim(),
      dt.nextElementSibling?.textContent?.trim(),
    ])
    expect(values).toContainEqual(['Configured target', configured])
    expect(values).toContainEqual(['Elapsed working time', elapsed])
    expect(root.textContent).not.toContain('1 minutes')
  },
)
