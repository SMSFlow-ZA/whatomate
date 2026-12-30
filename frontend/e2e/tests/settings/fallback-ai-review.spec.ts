import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { ApiHelper } from '../../helpers/api'
import { inboxContrast } from '../../helpers/inbox-contrast'

const zero = '00000000-0000-0000-0000-000000000000'
const connection = {
  id: '00000000-0000-4000-8000-00000000c018',
  name: 'Synthetic SMSFlow connection',
  enabled: true,
  max_segments: 3,
  capabilities: { text: true, inbound: false, delivery_reports: true },
}
async function signedIn(page: Page) {
  expect(new URL(process.env.BASE_URL!).hostname).toBe('127.0.0.1')
  const api = new ApiHelper(page.request)
  await api.loginAsAdmin()
  const me = (await (await api.get('/api/me')).json()).data
  await page.addInitScript(
    (user) => localStorage.setItem('user', JSON.stringify(user)),
    me,
  )
  return api
}
async function captures(
  page: Page,
  info: TestInfo,
  name: string,
  selector: string,
) {
  for (const theme of ['light', 'dark'])
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 })
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('light', theme === 'light')
        document.documentElement.classList.toggle('dark', theme === 'dark')
      }, theme)
      await page
        .locator(selector)
        .filter({ visible: true })
        .first()
        .scrollIntoViewIfNeeded()
      if (selector.startsWith('form'))
        await page.locator(selector).evaluate((element) =>
          element.scrollIntoView({ block: 'start', behavior: 'instant' }),
        )
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: info.outputPath(`${name}-${theme}-${width}.png`),
        animations: 'disabled',
      })
    }
  await page.setViewportSize({ width: 1440, height: 1050 })
}
async function themeContrast(page: Page, selector: string) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      document.documentElement.classList.toggle('light', theme === 'light')
      document.documentElement.classList.toggle('dark', theme === 'dark')
    }, theme)
    // Theme colours transition for 200 ms; measure their settled state.
    await page.waitForTimeout(250)
    const result = await inboxContrast(page, true, false, selector)
    expect(result.filter((x) => x.ratio + 0.01 < x.minimum)).toEqual([])
  }
}

test('fallback is per message, preserves the authored SMS alternative and remains blocked under holds', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const api = await signedIn(page),
    contact = await api.createContact(
      '2782' + Date.now().toString().slice(-7),
      'Synthetic fallback review',
    )
  let posts = 0
  await page.route('**/api/channels', (r) =>
    r.fulfill({
      json: {
        status: 'success',
        data: {
          connections: [connection],
          dispatch_stopped: true,
          outbound_held: true,
        },
      },
    }),
  )
  await page.route('**/api/contacts/*/messages', async (r) => {
    if (r.request().method() === 'POST') {
      posts++
      await r.fulfill({
        status: 423,
        json: { status: 'error', message: 'Held synthetic send' },
      })
    } else await r.continue()
  })
  try {
    await page.goto(`/chat/${contact.id}`)
    const fallback = page.getByLabel('Use SMS if WhatsApp cannot deliver', {
      exact: true,
    })
    await expect(fallback).not.toBeChecked()
    await expect(
      page.getByText('Applies to this message only.', { exact: true }),
    ).toBeVisible()
    await fallback.check()
    await page
      .getByRole('combobox', { name: 'SMS connection', exact: true })
      .selectOption(connection.id)
    await page
      .getByLabel('SMS version', { exact: true })
      .fill('Your synthetic enquiry update is ready. Contact the review team.')
    await expect(
      page.locator('.channel-options .sms-preview-counter'),
    ).toContainText('1 of 3 segments')
    await expect(
      page.getByText('Both messages may arrive', { exact: true }),
    ).toBeVisible()
    await captures(page, info, 'fallback-configured', '.channel-options')
    const timeout = page.getByLabel(
      'Also fall back if WhatsApp remains undelivered',
      { exact: true },
    )
    await expect(timeout).not.toBeChecked()
    await timeout.check()
    await expect(page.getByRole('spinbutton', { name: /Wait/ })).toHaveValue(
      '10',
    )
    await page.getByRole('spinbutton', { name: /Wait/ }).fill('1')
    await expect(
      page.getByRole('spinbutton', { name: /Wait/ }).locator('..'),
    ).not.toContainText('minutes')
    await page
      .locator('#inbox-reply-composer')
      .fill('Synthetic WhatsApp enquiry update')
    await page
      .getByLabel(/I confirm these recipients may receive this SMS/)
      .check()
    await page.locator('#inbox-reply-composer').press('Enter')
    expect(posts).toBe(0)
    await expect(
      page.getByRole('button', { name: 'Send', exact: true }),
    ).toBeDisabled()
    await page
      .getByLabel('SMS version', { exact: true })
      .fill('Hello {{contact_name}}')
    await expect(page.getByText(/Write the final SMS text here/)).toBeVisible()
    await captures(page, info, 'fallback-validation', '.channel-options')
    await themeContrast(
      page,
      '.channel-options label,.channel-options p,.channel-options button,.channel-options legend,.channel-options [role=status]',
    )
    await fallback.uncheck()
    await fallback.check()
    await expect(
      page.getByLabel(/I confirm these recipients may receive this SMS/),
    ).not.toBeChecked()
  } finally {
    await api.del(`/api/contacts/${contact.id}`)
  }
})

test('a successful synthetic send resets fallback but an uncertain send does not resubmit itself', async ({
  page,
}) => {
  test.setTimeout(90000)
  const api = await signedIn(page),
    contact = await api.createContact(
      '2783' + Date.now().toString().slice(-7),
      'Synthetic send reset',
    )
  let calls = 0,
    fail = false
  await page.route('**/api/channels', (r) =>
    r.fulfill({
      json: {
        status: 'success',
        data: {
          connections: [connection],
          dispatch_stopped: false,
          outbound_held: false,
        },
      },
    }),
  )
  await page.route('**/api/contacts/*/messages', async (r) => {
    if (r.request().method() !== 'POST') return r.continue()
    calls++
    if (fail)
      return r.fulfill({
        status: 503,
        json: { status: 'error', message: 'Synthetic outcome unavailable' },
      })
    const payload = r.request().postDataJSON()
    return r.fulfill({
      json: {
        status: 'success',
        data: {
          id: '00000000-0000-4000-8000-000000000018',
          contact_id: contact.id,
          direction: 'outgoing',
          message_type: 'text',
          content: payload.content,
          status: 'sent',
          created_at: new Date().toISOString(),
        },
      },
    })
  })
  try {
    await page.goto(`/chat/${contact.id}`)
    await page
      .getByLabel('Use SMS if WhatsApp cannot deliver', { exact: true })
      .check()
    await page
      .getByRole('combobox', { name: 'SMS connection', exact: true })
      .selectOption(connection.id)
    await page.locator('#inbox-reply-composer').fill('Synthetic outgoing text')
    await expect(page.locator('.sms-preview-counter')).toContainText(
      '1 of 3 segments',
    )
    await page
      .getByLabel(/I confirm these recipients may receive this SMS/)
      .check()
    await page.locator('#inbox-reply-composer').press('Enter')
    await expect.poll(() => calls).toBe(1)
    await expect(
      page.getByLabel('Use SMS if WhatsApp cannot deliver', { exact: true }),
    ).not.toBeChecked()
    await expect(page.locator('#inbox-reply-composer')).toHaveValue('')
    fail = true
    await page
      .getByLabel('Use SMS if WhatsApp cannot deliver', { exact: true })
      .check()
    await page
      .getByRole('combobox', { name: 'SMS connection', exact: true })
      .selectOption(connection.id)
    await page
      .locator('#inbox-reply-composer')
      .fill('Preserved uncertain draft')
    await expect(page.locator('.sms-preview-counter')).toContainText(
      '1 of 3 segments',
    )
    await page
      .getByLabel(/I confirm these recipients may receive this SMS/)
      .check()
    await page.locator('#inbox-reply-composer').press('Enter')
    await expect.poll(() => calls).toBe(2)
    await expect(page.locator('#inbox-reply-composer')).toHaveValue(
      'Preserved uncertain draft',
    )
    await expect(
      page.getByLabel('Use SMS if WhatsApp cannot deliver', { exact: true }),
    ).toBeChecked()
    await page.waitForTimeout(450)
    expect(calls).toBe(2)
  } finally {
    await api.del(`/api/contacts/${contact.id}`)
  }
})

test('SMS attempt recovery keeps separate outcomes and has no blind retry', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const api = await signedIn(page),
    contact = await api.createContact(
      '2784' + Date.now().toString().slice(-7),
      'Synthetic delivery investigation',
    )
  const id = '00000000-0000-4000-8000-000000000019'
  await page.route('**/api/contacts/*/messages*', (r) =>
    r.fulfill({
      json: {
        status: 'success',
        data: {
          messages: [
            {
              id,
              contact_id: contact.id,
              direction: 'outgoing',
              message_type: 'text',
              content: { body: 'Synthetic enquiry update' },
              status: 'failed',
              channel: 'whatsapp',
              created_at: new Date().toISOString(),
              delivery_attempts: [
                {
                  id: 'original-whatsapp-attempt',
                  channel: 'whatsapp',
                  status: 'failed',
                  is_fallback: false,
                },
                {
                  id: 'original-sms-attempt',
                  channel: 'sms',
                  status: 'unknown',
                  is_fallback: true,
                  connection_id: connection.id,
                  text: 'Synthetic SMS version',
                },
              ],
            },
          ],
          has_more: false,
        },
      },
    }),
  )
  try {
    await page.goto(`/chat/${contact.id}`)
    await page.getByText('Delivery attempts (2)', { exact: true }).click()
    await expect(
      page.getByText('SMS fallback · Unknown', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText(/Attempt reference: original-sms-attempt/),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Retry sending', exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByText(/do not create a replacement send/),
    ).toBeVisible()
    await captures(page, info, 'fallback-recovery', 'details[open]')
  } finally {
    await api.del(`/api/contacts/${contact.id}`)
  }
})

async function aiPage(
  page: Page,
  state: any,
  mutations: any[],
  failRead = () => false,
) {
  await signedIn(page)
  await page.route('**/api/chatbot/ai-connections', async (r) => {
    if (r.request().method() === 'GET')
      return failRead()
        ? r.fulfill({ status: 503, json: { status: 'error' } })
        : r.fulfill({ json: { status: 'success', data: state } })
    mutations.push({ path: 'create', payload: r.request().postDataJSON() })
    return r.fulfill({
      json: { status: 'success', data: { id: 'new-synthetic' } },
    })
  })
  await page.route('**/api/chatbot/ai-connections/**', async (r) => {
    const path = r.request().url().split('/').pop()
    mutations.push({
      path,
      payload: r.request().postData() ? r.request().postDataJSON() : {},
    })
    if (path === 'test') {
      state.connections[0].ready = true
      state.connections[0].tested_at = new Date().toISOString()
      return r.fulfill({
        json: { status: 'success', data: { latency_ms: 24 } },
      })
    }
    return r.fulfill({ json: { status: 'success', data: {} } })
  })
  await page.goto('/settings/chatbot')
  await page.getByRole('tab', { name: 'AI', exact: true }).click()
}
function aiSettings() {
  return {
    enabled: true,
    can_write: true,
    connections: [] as any[],
    assignments: [] as any[],
    endpoints: [
      {
        id: 'synthetic-foundry',
        label: 'Synthetic Foundry endpoint',
        kind: 'foundry',
        host: 'synthetic.openai.azure.com',
        local_only: false,
      },
      {
        id: 'synthetic-local',
        label: 'Synthetic local gateway',
        kind: 'compatible',
        host: 'gateway.example.test',
        local_only: true,
      },
    ],
    accounts: [
      {
        id: '00000000-0000-4000-8000-00000000a019',
        name: 'Synthetic WhatsApp account',
      },
    ],
  }
}
const aiProfile = () => ({
  id: '00000000-0000-4000-8000-00000000f019',
  name: 'Synthetic Foundry connection',
  model: 'demo-chat',
  endpoint_id: 'synthetic-foundry',
  enabled: true,
  ready: true,
  revision: 4,
})

test('AI setup separates incomplete, saved and tested states on desktop and mobile', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const state = aiSettings(),
    mutations: any[] = []
  await aiPage(page, state, mutations)
  await expect(
    page.getByText('No AI connections', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Save connection', exact: true }),
  ).toBeDisabled()
  await captures(page, info, 'ai-empty', '.ai-connections')
  await page
    .getByLabel('Connection name', { exact: true })
    .fill('Synthetic Foundry connection')
  await page
    .getByLabel('Approved endpoint', { exact: true })
    .selectOption('synthetic-foundry')
  await page.getByLabel('Deployment name', { exact: true }).fill('demo-chat')
  await page.getByLabel('API key', { exact: true }).fill('synthetic-review-key')
  await page.getByLabel('Connection name', { exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Approved endpoint', { exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Deployment name', { exact: true })).toBeFocused()
  await expect(
    page.getByRole('button', { name: 'Save connection', exact: true }),
  ).toBeEnabled()
  await captures(
    page,
    info,
    'ai-foundry-unsaved',
    'form[aria-labelledby="ai-connection-form-heading"]',
  )
  expect(mutations).toHaveLength(0)
  await expect(
    page.getByRole('switch', { name: 'Enable AI Responses', exact: true }),
  ).not.toBeChecked()
})

test('AI assignment discloses actual data and invalidates approval when a data choice changes', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const state = aiSettings(),
    mutations: any[] = []
  state.connections = [aiProfile()]
  await aiPage(page, state, mutations)
  const form = page.locator('form[aria-labelledby="ai-assignment-heading"]')
  await form
    .getByLabel('Connection', { exact: true })
    .selectOption(state.connections[0].id)
  await expect(
    form.getByLabel('Include conversation history', { exact: true }),
  ).not.toBeChecked()
  await expect(form.getByLabel(/Include existing AI context/)).not.toBeChecked()
  const ack = form.getByLabel(
    'I acknowledge and approve the data shared with this AI connection.',
    { exact: true },
  )
  await expect(ack).not.toBeChecked()
  await expect(
    form.getByRole('button', { name: 'Save assignment', exact: true }),
  ).toBeDisabled()
  await captures(
    page,
    info,
    'ai-data-approval',
    'form[aria-labelledby="ai-assignment-heading"]',
  )
  await ack.check()
  await expect(
    form.getByRole('button', { name: 'Save assignment', exact: true }),
  ).toBeEnabled()
  await form.getByLabel('Include conversation history', { exact: true }).check()
  await expect(ack).not.toBeChecked()
  await ack.check()
  await form
    .getByRole('button', { name: 'Save assignment', exact: true })
    .click()
  await expect.poll(() => mutations.length).toBe(1)
  expect(mutations[0]).toMatchObject({
    path: 'assignment',
    payload: {
      account_id: zero,
      connection_revision: 4,
      data_sharing_acknowledged: true,
      include_history: true,
      include_context: false,
    },
  })
  await themeContrast(
    page,
    '.ai-connections p,.ai-connections label,.ai-connections button,.ai-connections h3,.ai-connections h4,.ai-connections h5,.ai-connections [data-slot=badge]',
  )
})

test('AI failed lookup is recoverable and qualification requires an explicit synthetic test', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const state = aiSettings(),
    mutations: any[] = []
  state.connections = [{ ...aiProfile(), ready: false }]
  let fail = true
  await aiPage(page, state, mutations, () => fail)
  await expect(
    page.getByText('AI connections could not load', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('No AI connections', { exact: true }),
  ).toHaveCount(0)
  fail = false
  await page
    .getByRole('button', { name: 'Retry loading connections', exact: true })
    .click()
  await expect(
    page.getByText('Needs a connection test', { exact: true }),
  ).toBeVisible()
  await captures(page, info, 'ai-needs-test', '.ai-connections')
  await page
    .getByRole('button', {
      name: 'Test connection Synthetic Foundry connection',
      exact: true,
    })
    .click()
  await expect(page.getByText('Ready', { exact: true })).toBeVisible()
  await expect(page.getByText(/Connection test passed in 24 ms/)).toBeVisible()
  expect(mutations).toHaveLength(1)
  expect(mutations[0].path).toBe('test')
  await expect(
    page.getByRole('switch', { name: 'Enable AI Responses', exact: true }),
  ).not.toBeChecked()
})
