import { randomUUID } from 'node:crypto'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { Client } from 'pg'
import { ApiHelper } from '../../helpers/api'
import { createTestScope } from '../../framework'
import { inboxContrast } from '../../helpers/inbox-contrast'

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  target: string,
) {
  for (const theme of ['light', 'dark'])
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 950 : 1100 })
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        document.documentElement.classList.toggle('light', theme === 'light')
      }, theme)
      await page.locator(target).scrollIntoViewIfNeeded()
      await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
        for (const a of document.getAnimations()) {
          if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
            try {
              a.finish()
            } catch {}
        }
      })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      const contrast = await inboxContrast(page, true)
      expect(contrast.filter((c) => c.ratio < c.minimum)).toEqual([])
      await info.attach(name + '-' + theme + '-' + width + '-contrast', {
        body: JSON.stringify(contrast),
        contentType: 'application/json',
      })
      if (width === 390) {
        const small = await page
          .locator(target + ' button:visible')
          .evaluateAll((items) =>
            items
              .filter((b) => {
                const r = b.getBoundingClientRect()
                return r.height < 43.9 || r.width < 43.9
              })
              .map((b) => b.textContent),
          )
        expect(small).toEqual([])
      }
      if (process.env.INBOX_CAPTURE)
        await page.screenshot({
          path: info.outputPath(name + '-' + theme + '-' + width + '.png'),
          animations: 'disabled',
        })
    }
  await page.setViewportSize({ width: 1440, height: 1100 })
}

test('reviews reusable routing policies, separates current values and recovers stale applications', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180000)
  page.setDefaultTimeout(12000)
  const database = process.env.TEST_DATABASE_URL
  expect(database).toBeTruthy()
  const url = new URL(database!)
  expect(['fixture', 'whatomate_test']).toContain(url.pathname.slice(1))
  expect(
    url.hostname.startsWith('whatomate-inbox-') ||
      ['127.0.0.1', 'localhost'].includes(url.hostname),
  ).toBe(true)
  expect(['127.0.0.1', 'localhost']).toContain(
    new URL(process.env.BASE_URL!).hostname,
  )
  const api = new ApiHelper(request),
    scope = createTestScope('routing-review')
  await api.loginAsAdmin()
  const profile = (await (await api.get('/api/me')).json()).data
  const before = (await (await api.get('/api/inbox/workflows')).json()).data
    .enabled
  expect((await api.put('/api/inbox/workflows', { enabled: true })).ok()).toBe(
    true,
  )
  const account = await api.createWhatsAppAccount({
    name: 'Demo support',
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000013',
    access_token: 'synthetic-do-not-send',
  })
  const created = await api.post('/api/teams', {
    name: 'Demo support team',
    assignment_strategy: 'round_robin',
  })
  expect(created.ok()).toBe(true)
  const team = (await created.json()).data.team.id
  expect(
    (
      await api.post('/api/teams/' + team + '/members', {
        user_id: profile.id,
        role: 'agent',
      })
    ).ok(),
  ).toBe(true)
  const sql = new Client({ connectionString: database })
  await sql.connect()
  await sql.query(
    'UPDATE users SET is_available=true WHERE id=$1 AND organization_id=$2',
    [profile.id, profile.organization_id],
  )
  let policy = ''
  try {
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto('/settings/teams/' + team)
    const workload = page.getByRole('region', {
      name: 'Inbox workload',
      exact: true,
    })
    await workload
      .getByRole('combobox', { name: 'WhatsApp account', exact: true })
      .selectOption(account.id)
    const routing = page.getByRole('region', {
      name: 'Routing policy',
      exact: true,
    })
    await expect(routing.getByTestId('routing-applied-settings')).toContainText(
      'Round robin',
    )
    await expect(
      routing.getByRole('button', { name: 'Review changes', exact: true }),
    ).toBeDisabled()
    await capture(
      page,
      info,
      '01-mobile-ready-settings',
      '.inbox-panel:has(#routing-policy-heading)',
    )
    await routing
      .getByRole('button', { name: 'New routing policy', exact: true })
      .click()
    await routing.getByLabel('Name', { exact: true }).fill('Balanced demo team')
    await routing
      .getByLabel('Description', { exact: true })
      .fill(
        'Synthetic review: active capacity and rolling assignment rate are independent.',
      )
    await routing
      .getByRole('combobox', { name: 'Inbox assignment strategy', exact: true })
      .selectOption('load_balanced')
    await routing
      .getByLabel("Also replace selected agents' active-case limits")
      .check()
    await routing
      .getByLabel('Maximum Open and Pending cases', { exact: true })
      .fill('5')
    await routing
      .getByLabel('Limit how many new assignments an agent receives')
      .check()
    await routing
      .getByLabel('Maximum new assignments', { exact: true })
      .fill('4')
    await routing
      .getByLabel('Rolling window in minutes', { exact: true })
      .fill('60')
    await capture(
      page,
      info,
      '02-policy-editor',
      '.inbox-panel:has(#routing-policy-heading)',
    )
    const [saved] = await Promise.all([
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/inbox/routing-policies' &&
          r.request().method() === 'POST',
      ),
      routing.getByRole('button', { name: 'Save', exact: true }).click(),
    ])
    expect(saved.ok()).toBe(true)
    policy = (await saved.json()).data.policy.id
    await expect(
      routing.getByRole('combobox', { name: 'Policy template', exact: true }),
    ).toHaveValue(policy)
    await expect(routing.getByTestId('routing-applied-settings')).toContainText(
      'No inbox override',
    )
    await capture(
      page,
      info,
      '03-policy-selection',
      '.inbox-panel:has(#routing-policy-heading)',
    )
    await routing
      .getByRole('button', { name: 'Review changes', exact: true })
      .click()
    const dialog = page.getByRole('dialog', { name: 'Review routing changes' })
    await expect(
      dialog.getByRole('columnheader', { name: 'Replacement', exact: true }),
    ).toBeVisible()
    await expect(
      dialog.getByRole('cell', { name: 'Unlimited', exact: true }),
    ).toBeVisible()
    await capture(
      page,
      info,
      '04-current-replacement-review',
      '[role="dialog"]',
    )
    // A real configuration change after preview must reject the old confirmation.
    const changed = await api.put(
      '/api/inbox/teams/' + team + '/capacity/' + account.id,
      { agent_id: profile.id, max_active: 2 },
    )
    expect(changed.ok()).toBe(true)
    await dialog
      .getByRole('button', { name: 'Apply reviewed settings', exact: true })
      .click()
    await expect(dialog.getByRole('alert')).toContainText('settings changed')
    await expect(
      dialog.getByRole('button', {
        name: 'Apply reviewed settings',
        exact: true,
      }),
    ).toBeDisabled()
    await capture(page, info, '05-stale-review-recovery', '[role="dialog"]')
    await dialog
      .getByRole('button', { name: 'Prepare fresh review', exact: true })
      .click()
    await expect(
      dialog.getByRole('cell', { name: '2', exact: true }),
    ).toBeVisible()
    await dialog
      .getByRole('button', { name: 'Apply reviewed settings', exact: true })
      .click()
    await expect(dialog).toBeHidden()
    await expect(routing.getByTestId('routing-applied-settings')).toContainText(
      'Load balanced',
    )
    // A failed workload refresh cannot be presented as a fresh successful lookup.
    await page.route(
      '**/api/inbox/teams/' + team + '/capacity/' + account.id,
      (route) =>
        route.fulfill({
          status: 503,
          body: '{"error":"synthetic_unavailable"}',
          contentType: 'application/json',
        }),
    )
    await workload.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(workload.getByRole('alert')).toBeVisible()
    await capture(
      page,
      info,
      '06-workload-retry',
      '.inbox-panel:has(#routing-policy-heading)',
    )
    await page.unroute('**/api/inbox/teams/' + team + '/capacity/' + account.id)
    await workload.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(workload.getByRole('alert')).toBeHidden()
    const automatic = (await (await api.get('/api/inbox/automation')).json())
      .data
    expect(automatic.enabled).toBe(false)
    expect(automatic.dispatch_available).toBe(false)
  } finally {
    if (policy) {
      const p = (
        await (await api.get('/api/inbox/routing-policies')).json()
      ).data.policies.find((p: { id: string }) => p.id === policy)
      if (p)
        await api.put('/api/inbox/routing-policies/' + policy, {
          revision: p.revision,
          archive: true,
        })
    }
    await api.put('/api/inbox/workflows', { enabled: before })
    await api.del('/api/teams/' + team)
    await api.del('/api/accounts/' + account.id)
    await sql.end()
  }
})

test('reviews and cancels a supervisor override before recording one genuine case assignment', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180000)
  page.setDefaultTimeout(12000)
  const database = process.env.TEST_DATABASE_URL!
  expect(database).toBeTruthy()
  const url = new URL(database)
  expect(['fixture', 'whatomate_test']).toContain(url.pathname.slice(1))
  expect(url.hostname.startsWith('whatomate-inbox-')).toBe(true)
  expect(['127.0.0.1', 'localhost']).toContain(
    new URL(process.env.BASE_URL!).hostname,
  )
  const api = new ApiHelper(request),
    scope = createTestScope('routing-override')
  await api.loginAsAdmin()
  const profile = (await (await api.get('/api/me')).json()).data
  const before = (await (await api.get('/api/inbox/workflows')).json()).data
    .enabled
  await api.put('/api/inbox/workflows', { enabled: true })
  const account = await api.createWhatsAppAccount({
    name: 'Demo override inbox',
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000014',
    access_token: 'synthetic-do-not-send',
  })
  const contact = await api.createContact(
    scope.phone(),
    'Synthetic assignment review',
  )
  const thread = '/api/inbox/accounts/' + account.id + '/contacts/' + contact.id
  const current = (await (await api.put(thread, { status: 'open' })).json())
    .data.case
  const sql = new Client({ connectionString: database })
  await sql.connect()
  try {
    await sql.query(
      'UPDATE users SET is_available=true WHERE id=$1 AND organization_id=$2',
      [profile.id, profile.organization_id],
    )
    await sql.query(
      "INSERT INTO messages(id,organization_id,whats_app_account,contact_id,direction,message_type,content,status,created_at,updated_at) VALUES($1,$2,$3,$4,'incoming','text','Synthetic assignment review enquiry','read',now(),now())",
      [randomUUID(), profile.organization_id, account.name, contact.id],
    )
    await sql.query(
      'UPDATE contacts SET last_inbound_at=now(),last_message_at=now() WHERE id=$1 AND organization_id=$2',
      [contact.id, profile.organization_id],
    )
    // Seed only an owned synthetic receipt; no provider operation takes place.
    await sql.query(
      'INSERT INTO inbox_agent_assignment_rates(organization_id,account_id,agent_id,max_assignments,window_seconds,revision) VALUES($1,$2,$3,1,3600,1)',
      [profile.organization_id, account.id, profile.id],
    )
    await sql.query(
      'INSERT INTO inbox_assignment_receipts(organization_id,account_id,agent_id,case_id,assigned_at) VALUES($1,$2,$3,$4,now())',
      [profile.organization_id, account.id, profile.id, current.id],
    )
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto(
      '/chat/' +
        contact.id +
        '?inbox_account_id=' +
        account.id +
        '&inbox_account=' +
        encodeURIComponent(account.name) +
        '&case_id=' +
        current.id,
    )
    await page
      .getByRole('button', { name: 'Assign to agent', exact: true })
      .click()
    const dialog = page.getByRole('dialog', { name: 'Assign this case' })
    await expect(
      dialog
        .getByText('Assignment-rate limit reached.', { exact: true })
        .first(),
    ).toBeVisible()
    await capture(page, info, '07-assignment-restriction', '[role="dialog"]')
    await page.setViewportSize({ width: 1440, height: 1100 })
    await dialog
      .getByLabel('Assignment limit override reason (optional)', {
        exact: false,
      })
      .fill('Synthetic urgency reviewed by supervisor')
    await dialog.locator('#inbox-assign-' + profile.id).click()
    await expect(
      dialog.getByRole('heading', { name: 'Review supervisor override' }),
    ).toBeFocused()
    await capture(page, info, '08-override-confirmation', '[role="dialog"]')
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(
      (await (await api.get(thread)).json()).data.case.assignee_id,
    ).toBeFalsy()
    await dialog.locator('#inbox-assign-' + profile.id).click()
    await dialog
      .getByRole('button', { name: 'Confirm override and assign', exact: true })
      .click()
    await expect(dialog).toBeHidden()
    const assigned = (await (await api.get(thread)).json()).data.case
    expect(assigned.assignee_id).toBe(profile.id)
    expect(
      (
        await sql.query(
          'SELECT count(*)::int n FROM inbox_assignment_receipts WHERE organization_id=$1 AND account_id=$2 AND agent_id=$3',
          [profile.organization_id, account.id, profile.id],
        )
      ).rows[0].n,
    ).toBe(2)
    expect(
      (
        await sql.query(
          "SELECT detail FROM inbox_case_activities WHERE case_id=$1 AND kind='assignment_rate_override'",
          [current.id],
        )
      ).rows[0].detail,
    ).toBe('Synthetic urgency reviewed by supervisor')
  } finally {
    await api.put('/api/inbox/workflows', { enabled: before })
    await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
    await sql.end()
  }
})
