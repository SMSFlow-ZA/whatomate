import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { ApiHelper } from '../../helpers/api'
import { inboxContrast } from '../../helpers/inbox-contrast'

test.describe.configure({ mode: 'serial' })
test.use({ actionTimeout: 12000 })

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
      await page.locator(selector).filter({ visible: true }).first().scrollIntoViewIfNeeded()
      await page.waitForTimeout(200) // Let the canvas resize observer apply its viewport transform.
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      const source = await page.getByRole('link', { name: 'Source code (AGPL)', exact: true }).boundingBox()
      if (source) for (const part of await page.locator('.sms-preview-counter span:visible').all()) {
        const box = await part.boundingBox()
        if (box) expect(box.x + box.width <= source.x || box.x >= source.x + source.width || box.y + box.height <= source.y || box.y >= source.y + source.height).toBe(true)
      }
      await page.screenshot({
        path: info.outputPath(`${name}-${theme}-${width}.png`),
        animations: 'disabled',
      })
    }
  await page.setViewportSize({ width: 1440, height: 1050 })
}

test('flow copies retain configuration, remain inactive after editing and distinguish loading from empty', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  const api = await signedIn(page),
    suffix = Date.now().toString(36)
  const name = `Demo enquiry ${suffix}`
  const graph = {
    version: 2,
    entry_node: 'welcome',
    nodes: [
      {
        id: 'welcome',
        type: 'message',
        label: 'Welcome',
        position: { x: 200, y: 200 },
        config: { message: 'Synthetic welcome' },
      },
      {
        id: 'finish',
        type: 'end',
        label: 'Finish',
        position: { x: 200, y: 400 },
        config: { message: 'Synthetic completion' },
      },
    ],
    edges: [{ from: 'welcome', to: 'finish', condition: 'default' }],
  }
  const created = await api.post('/api/chatbot/flows', {
    name,
    description: 'Synthetic configuration only. No customer sends.',
    enabled: true,
    trigger_keywords: ['demo_' + suffix],
    graph,
    initial_message: 'Start safely',
    completion_message: 'Complete safely',
    on_complete_action: 'none',
  })
  expect(created.ok()).toBeTruthy()
  const source = (await created.json()).data
  const empty = await api.post('/api/chatbot/flows', {
    name: `Empty example ${suffix}`,
    description: 'Synthetic empty flow',
    enabled: false,
    graph: { version: 2, entry_node: '', nodes: [], edges: [] },
  })
  expect(empty.ok()).toBeTruthy()
  const emptyId = (await empty.json()).data.id
  try {
    await page.goto('/chatbot/flows')
    const row = page
      .getByRole('row')
      .filter({ has: page.getByText(name, { exact: true }) })
    await expect(row).toBeVisible()
    await expect(
      row.getByRole('cell', { name: '2', exact: true }),
    ).toBeVisible()
    const result = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/api/chatbot/flows/${source.id}/duplicate`) &&
        r.request().method() === 'POST',
    )
    await row
      .getByRole('button', { name: 'Duplicate flow', exact: true })
      .click()
    const copy = (await (await result).json()).data
    const copied = page
      .getByRole('row')
      .filter({ has: page.getByText(`${name} (Copy)`, { exact: true }) })
    await expect(copied).toBeVisible()
    await expect(copied.getByText('Inactive', { exact: true })).toBeVisible()
    await expect(
      page.getByText(
        'An inactive copy has been created. Your original flow remains unchanged.',
      ),
    ).toBeVisible()
    await captures(page, info, 'flow-copy-list', 'table')
    await page.goto(`/chatbot/flows/${copy.id}/edit`)
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
      `${name} (Copy)`,
    )
    await expect(page.getByRole('switch', { name: 'Status' })).not.toBeChecked()
    await expect(page.locator('.vue-flow__node-message')).toBeVisible()
    await captures(page, info, 'copied-graph', 'header')
    await page
      .getByLabel('Name', { exact: true })
      .fill('Independent copied flow')
    await page.getByRole('button', { name: 'Save Flow', exact: true }).click()
    await expect
      .poll(
        async () =>
          (await (await api.get(`/api/chatbot/flows/${copy.id}`)).json()).data
            .name,
      )
      .toBe('Independent copied flow')
    const saved = (
      await (await api.get(`/api/chatbot/flows/${copy.id}`)).json()
    ).data
    expect(saved.is_enabled).toBe(false)
    expect(
      saved.graph.nodes.filter((n: any) => n.type !== 'start'),
    ).toHaveLength(2)
    const original = (
      await (await api.get(`/api/chatbot/flows/${source.id}`)).json()
    ).data
    expect(original.name).toBe(name)
    expect(original.is_enabled).toBe(true)
    expect(original.graph).toEqual(graph)
    await page.goto(`/chatbot/flows/${emptyId}/edit`)
    await expect(
      page.getByText('No conversation steps', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Preview', exact: true }),
    ).toBeDisabled()
    await captures(page, info, 'empty-flow', 'header')
    await page.route(`**/api/chatbot/flows/${copy.id}`, async (route) => {
      await route.fulfill({
        status: 503,
        json: { status: 'error', message: 'Synthetic read failure' },
      })
    })
    await page.goto(`/chatbot/flows/${copy.id}/edit`)
    await expect(
      page.getByText('Failed to load flow', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText('No conversation steps', { exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Save Flow', exact: true }),
    ).toBeDisabled()
    await page.unroute(`**/api/chatbot/flows/${copy.id}`)
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
      'Independent copied flow',
    )
    expect((await api.del(`/api/chatbot/flows/${copy.id}`)).ok()).toBeTruthy()
  } finally {
    await api.del(`/api/chatbot/flows/${source.id}`)
    await api.del(`/api/chatbot/flows/${emptyId}`)
  }
})

test('channel setup explains holds, keeps credentials write-only and validates partial replacements', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  await signedIn(page)
  const c = {
    id: '00000000-0000-4000-8000-00000000c017',
    name: 'Demo SMSFlow connection',
    provider: 'smsflow',
    enabled: false,
    max_segments: 3,
    capabilities: { text: true, inbound: false, delivery_reports: true },
    balance: { amount: '100', unit: 'credits' },
    balance_threshold: '100',
    low_balance: false,
    poll_failures: 0,
  }
  const mutations: any[] = []
  await page.route('**/api/channel-connections', (r) =>
    r.fulfill({ json: { status: 'success', data: { connections: [c] } } }),
  )
  await page.route('**/api/channels/providers', (r) =>
    r.fulfill({
      json: {
        status: 'success',
        data: { credentials_configured: true, providers: [{ id: 'smsflow' }] },
      },
    }),
  )
  await page.route('**/api/channels/health', (r) =>
    r.fulfill({
      json: { status: 'success', data: { dispatch_stopped: true } },
    }),
  )
  await page.route(`**/api/channel-connections/${c.id}`, async (r) => {
    mutations.push(r.request().postDataJSON())
    await r.fulfill({ json: { status: 'success', data: c } })
  })
  await page.goto('/settings/channels')
  await expect(
    page.getByText('SMS sending is paused by the host', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Enable dispatch', exact: true }),
  ).toBeDisabled()
  await expect(
    page.getByRole('button', { name: 'Save connection', exact: true }),
  ).toBeDisabled()
  await captures(page, info, 'channels-held', '.channel-settings')
  await page
    .getByRole('button', { name: 'Edit / rotate credentials', exact: true })
    .click()
  await expect(
    page.getByRole('heading', { name: 'Existing credentials' }),
  ).toBeVisible()
  await expect(page.getByLabel('Client secret', { exact: true })).toHaveValue(
    '',
  )
  await expect(
    page.getByRole('button', { name: 'Save changes', exact: true }),
  ).toBeEnabled()
  await captures(page, info, 'channel-credential-edit', 'form')
  await page
    .getByLabel('Client ID', { exact: true })
    .fill('synthetic-replacement')
  await expect(
    page.getByRole('button', { name: 'Save changes', exact: true }),
  ).toBeDisabled()
  await expect(
    page.getByText(/Enter both a Client ID and Client secret/),
  ).toBeVisible()
  await page.getByLabel('Client ID', { exact: true }).fill('')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect.poll(() => mutations.length).toBe(1)
  expect(mutations[0].credentials).toBeUndefined()
  expect(mutations[0].enabled).toBe(false)
  expect(mutations[0].bot_flow_id).toBe('')
  // Measure semantic notices in their actual light and dark rendered colors.
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => {
      document.documentElement.classList.toggle('light', t === 'light')
      document.documentElement.classList.toggle('dark', t === 'dark')
    }, theme)
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        try { animation.finish() } catch { /* infinite activity indicators */ }
      }
    })
    await page
      .locator('.channel-settings')
      .evaluate((el) => el.classList.add('inbox-ui'))
    const measured = await inboxContrast(
      page,
      true,
      false,
      '.channel-settings p,.channel-settings label,.channel-settings button,.channel-settings h2,.channel-settings [role=note]',
    )
    expect(measured.filter((x) => x.ratio + 0.01 < x.minimum)).toEqual([])
  }
})

test('SMS composer keeps WhatsApp default and blocks held sending while counting the final text', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const api = await signedIn(page)
  const contact = await api.createContact(
    '2782' + Date.now().toString().slice(-7),
    'Synthetic SMS customer',
  )
  try {
  const c = {
    id: '00000000-0000-4000-8000-00000000c018',
    name: 'Demo SMSFlow connection',
    enabled: true,
    max_segments: 3,
    capabilities: { text: true, inbound: false },
  }
  let sends = 0
  await page.route('**/api/channels', (r) =>
    r.fulfill({
      json: {
        status: 'success',
        data: { connections: [c], dispatch_stopped: true, outbound_held: true },
      },
    }),
  )
  await page.route('**/api/contacts/*/messages', async (r) => {
    if (r.request().method() === 'POST') {
      sends++
      await r.fulfill({
        status: 423,
        json: { status: 'error', message: 'Held' },
      })
    } else await r.continue()
  })
  await page.goto(`/chat/${contact.id}`)
  await expect(page.getByRole('combobox', { name: 'Send using', exact: true })).toHaveValue(
    'whatsapp',
  )
  await page.getByRole('combobox', { name: 'Send using', exact: true }).selectOption('sms')
  await page.getByRole('combobox', { name: 'SMS connection', exact: true }).selectOption(c.id)
  await expect(page.getByText('0 characters', { exact: true })).toBeVisible()
  await expect(page.getByText('0 of 3 segments', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Attach file', exact: true }),
  ).toHaveCount(0)
  await captures(page, info, 'sms-composer-held', '.channel-options')
  await page.locator('#inbox-reply-composer').fill('Synthetic SMS ^ test')
  await expect(
    page.getByText('1 of 3 segments · GSM-7', { exact: true }),
  ).toBeVisible()
  await page
    .getByLabel(/I confirm these recipients may receive this SMS/)
    .check()
  await page.locator('#inbox-reply-composer').press('Enter')
  expect(sends).toBe(0)
  await expect(page.locator('form button[type=submit]')).toBeDisabled()
  } finally { await api.del(`/api/contacts/${contact.id}`) }
})
