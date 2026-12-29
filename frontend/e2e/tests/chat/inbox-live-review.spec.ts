import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { Client } from 'pg'
import { ApiHelper } from '../../helpers/api'
import { createTestScope } from '../../framework'
import { inboxContrast } from '../../helpers/inbox-contrast'

test.use({ actionTimeout: 10000 })

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  selector: string,
) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 950 : 1050 })
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('dark', theme === 'dark')
        document.documentElement.classList.toggle('light', theme === 'light')
      }, theme)
      await page.locator(selector).first().scrollIntoViewIfNeeded()
      await page.evaluate(async () => {
        for (const animation of document.getAnimations()) {
          if (
            Number.isFinite(
              Number(animation.effect?.getComputedTiming().endTime),
            )
          ) {
            try {
              animation.finish()
            } catch {
              /* Keep non-finishable effects. */
            }
          }
        }
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
      })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      const contrast = await inboxContrast(page, true)
      expect(contrast.filter((entry) => entry.ratio < entry.minimum)).toEqual(
        [],
      )
      await info.attach(name + '-' + theme + '-' + width + '-contrast', {
        body: JSON.stringify(contrast),
        contentType: 'application/json',
      })
      if (process.env.INBOX_CAPTURE)
        await page.screenshot({
          path: info.outputPath(name + '-' + theme + '-' + width + '.png'),
          animations: 'disabled',
        })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1050 })
}

test('protects field configuration across independent staff sessions and clears only confirmed access loss', async ({
  page,
  request,
  browser,
}, info) => {
  test.setTimeout(180000)
  const database = process.env.TEST_DATABASE_URL!
  const dbURL = new URL(database)
  expect(dbURL.pathname).toBe('/fixture')
  expect(dbURL.hostname.startsWith('whatomate-inbox-')).toBe(true)
  expect(new URL(process.env.BASE_URL!).hostname).toBe('127.0.0.1')
  const api = new ApiHelper(request),
    scope = createTestScope('live-review')
  await api.loginAsAdmin()
  const feature = (await (await api.get('/api/inbox/workflows')).json()).data
    .enabled
  await api.put('/api/inbox/workflows', { enabled: true })
  const automatic = (await (await api.get('/api/inbox/automation')).json()).data
  expect(automatic.dispatch_available).toBe(false)
  const profile = (await (await api.get('/api/me')).json()).data
  const sql = new Client({ connectionString: database })
  await sql.connect()
  const outgoing = async () =>
    (
      await sql.query(
        "SELECT count(*)::int AS count FROM messages WHERE direction='outgoing'",
      )
    ).rows[0].count
  const sentBefore = await outgoing()
  const peerContext = await browser.newContext({
    baseURL: process.env.BASE_URL,
    ignoreHTTPSErrors: true,
  })
  const peer = new ApiHelper(peerContext.request)
  await peer.login('admin@admin.com', 'admin')
  const other = (await (await peer.get('/api/me')).json()).data
  expect(other.id).not.toBe(profile.id)
  const created = await api.post('/api/inbox/fields', {
    scope: 'case',
    key: scope
      .name('review_choices')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 60),
    label: 'Review choices',
    kind: 'select',
    options: ['New', 'Complete'],
    required_on_resolve: false,
  })
  expect(created.ok()).toBe(true)
  const field = (await created.json()).data.definition
  try {
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto('/settings/custom-fields')
    const row = page.locator('tr').filter({ hasText: field.key })
    await row.getByRole('button', { name: 'Edit', exact: true }).click()
    const editor = page.locator('#inbox-field-editor')
    const label = editor.getByRole('textbox', {
      name: 'Field label',
      exact: true,
    })
    await label.fill('Review choices — unsaved draft')
    await page
      .getByRole('textbox', { name: 'Choices, one per line', exact: true })
      .focus()
    const updatedAt = await page.locator('.inbox-refresh-time').textContent()
    expect(
      (
        await peer.put('/api/inbox/fields/' + field.id, {
          label: 'Review choices — colleague update',
          revision: field.revision,
        })
      ).ok(),
    ).toBe(true)
    // A normal read verifies authority while the editor deliberately stages new definitions.
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.locator('.inbox-changes-waiting')).toContainText(
      'Your current edits are protected.',
    )
    await expect(label).toHaveValue('Review choices — unsaved draft')
    expect(await page.locator('.inbox-refresh-time').textContent()).toBe(
      updatedAt,
    )
    await capture(
      page,
      info,
      '01-configuration-changes-waiting',
      '.inbox-changes-waiting',
    )
    await capture(
      page,
      info,
      '02-mobile-choices-guidance',
      '#inbox-choice-lock',
    )
    await expect(
      page.getByText('Choices cannot be changed after creation.', {
        exact: true,
      }),
    ).toHaveCount(1)
    await page.route('**/api/inbox/fields', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Synthetic temporary lookup failure' }),
      }),
    )
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: 'Could not load' }),
    ).toBeVisible()
    await expect(label).toHaveValue('Review choices — unsaved draft')
    await capture(
      page,
      info,
      '03-configuration-refresh-recovery',
      '#inbox-field-editor',
    )
    await page.unroute('**/api/inbox/fields')
    await page.route('**/api/inbox/fields', (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Synthetic confirmed read-access loss',
        }),
      }),
    )
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Your settings access changed.' }),
    ).toContainText(
      'The loaded configuration and unsaved edits have been cleared.',
    )
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Could not load custom fields.' }),
    ).toHaveCount(0)
    await expect(editor).toHaveCount(0)
    await expect(page.getByText('Loading', { exact: true })).toHaveCount(0)
    await expect(
      page.getByText('Review choices — unsaved draft', { exact: true }),
    ).toHaveCount(0)
    await capture(
      page,
      info,
      '04-confirmed-configuration-access-loss',
      '[role=alert]',
    )
    await page.unroute('**/api/inbox/fields')
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(
      page
        .locator('tr')
        .filter({ hasText: 'Review choices — colleague update' }),
    ).toBeVisible()
    await page
      .getByRole('button', { name: 'New field', exact: true })
      .first()
      .click()
    await page
      .locator('#inbox-field-editor')
      .getByRole('textbox', { name: 'Field label', exact: true })
      .fill('Review choices')
    await page
      .getByRole('combobox', { name: 'Field type', exact: true })
      .selectOption('select')
    await page
      .getByRole('textbox', { name: 'Choices, one per line', exact: true })
      .fill('New\nComplete')
    await capture(page, info, '05-new-field-mobile-ready', '#inbox-choice-lock')
    await page.setViewportSize({ width: 390, height: 550 })
    await page
      .getByRole('textbox', { name: 'Choices, one per line', exact: true })
      .focus()
    await page
      .getByRole('textbox', { name: 'Choices, one per line', exact: true })
      .scrollIntoViewIfNeeded()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)
    const latest = (
      await (await api.get('/api/inbox/fields')).json()
    ).data.definitions.find((d: any) => d.id === field.id)
    expect(latest.label).toBe('Review choices — colleague update')
    expect(await outgoing()).toBe(sentBefore)
    expect(
      (await (await api.get('/api/inbox/automation')).json()).data,
    ).toEqual(automatic)
  } finally {
    await page.close()
    await peerContext.close()
    const current = (
      await (await api.get('/api/inbox/fields')).json()
    ).data.definitions.find((d: any) => d.id === field.id)
    if (current)
      await api.put('/api/inbox/fields/' + field.id, {
        archive: true,
        revision: current.revision,
      })
    await api.put('/api/inbox/workflows', { enabled: feature })
    await sql.end()
  }
})

test('holds a case field draft through a concurrent update and transport outage without executing it', async ({
  page,
  request,
}, info) => {
  test.setTimeout(150000)
  const disposable = new URL(process.env.TEST_DATABASE_URL!)
  expect(disposable.pathname).toBe('/fixture')
  expect(disposable.hostname.startsWith('whatomate-inbox-')).toBe(true)
  expect(new URL(process.env.BASE_URL!).hostname).toBe('127.0.0.1')
  const api = new ApiHelper(request),
    scope = createTestScope('live-fields')
  await api.loginAsAdmin()
  const profile = (await (await api.get('/api/me')).json()).data
  const feature = (await (await api.get('/api/inbox/workflows')).json()).data
    .enabled
  await api.put('/api/inbox/workflows', { enabled: true })
  const automatic = (await (await api.get('/api/inbox/automation')).json()).data
  expect(automatic.dispatch_available).toBe(false)
  const account = await api.createWhatsAppAccount({
    name: scope.name('Support inbox'),
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000014',
    access_token: 'synthetic-never-send',
  })
  const contact = await api.createContact(
    scope.phone(),
    'Synthetic live-update enquiry',
  )
  const path = '/api/inbox/accounts/' + account.id + '/contacts/' + contact.id
  const current = (await (await api.put(path, { status: 'open' })).json()).data
    .case
  await api.post(path + '/assignment', {
    case_id: current.id,
    version: current.version,
    assignee_id: profile.id,
  })
  const response = await api.post('/api/inbox/fields', {
    key: scope
      .name('review_reference')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 60),
    label: 'Live review reference',
    scope: 'case',
    kind: 'text',
    required_on_resolve: false,
  })
  expect(response.ok()).toBe(true)
  const field = (await response.json()).data.definition
  await api.put(path + '/fields/' + field.id, {
    subject_id: current.id,
    value: 'Original server value',
  })
  try {
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto(
      '/chat/' +
        contact.id +
        '?inbox_account=' +
        encodeURIComponent(account.name) +
        '&inbox_account_id=' +
        account.id +
        '&case_id=' +
        current.id,
    )
    const fieldInput = page.locator('#field-input-' + field.id)
    if (!(await fieldInput.isVisible()))
      await page
        .getByRole('button', { name: 'Contact Info', exact: true })
        .click()
    await expect(fieldInput).toHaveValue('Original server value')
    await fieldInput.fill('Authored draft — do not send')
    await api.put(path + '/fields/' + field.id, {
      subject_id: current.id,
      value: 'Colleague saved value',
    })
    await expect(
      page.locator('.inbox-fields-panel .inbox-changes-waiting'),
    ).toBeVisible({ timeout: 40000 })
    await expect(fieldInput).toHaveValue('Authored draft — do not send')
    await capture(
      page,
      info,
      '06-case-field-draft-protected',
      '.inbox-fields-panel .inbox-changes-waiting',
    )
    await page.setViewportSize({ width: 1440, height: 1050 })
    await page.route('**/api/inbox/accounts/*/contacts/*/fields?*', (route) =>
      route.abort('failed'),
    )
    // Trigger the same visibility recovery read used after returning to the app.
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    )
    await expect(
      page.locator('.inbox-fields-panel').filter({ has: fieldInput }),
    ).toContainText('We could not refresh these fields.')
    await expect(fieldInput).toHaveValue('Authored draft — do not send')
    await page.unroute('**/api/inbox/accounts/*/contacts/*/fields?*')
    await page.route('**/api/inbox/accounts/*/contacts/*/fields?*', (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Synthetic lost case-field read access',
        }),
      }),
    )
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    )
    await expect(fieldInput).toHaveCount(0)
    await expect(
      page
        .locator('.inbox-fields-panel')
        .filter({ hasText: 'Access changed.' }),
    ).toBeVisible()
    await capture(
      page,
      info,
      '07-case-field-access-cleared',
      '.inbox-fields-panel',
    )
    await page.unroute('**/api/inbox/accounts/*/contacts/*/fields?*')
    const values = (
      await (await api.get(path + '/fields?case_id=' + current.id)).json()
    ).data.values
    expect(values.find((v: any) => v.definition_id === field.id).value).toBe(
      'Colleague saved value',
    )
    expect(
      (await (await api.get('/api/inbox/automation')).json()).data,
    ).toEqual(automatic)
  } finally {
    await page.close()
    await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
    await api.put('/api/inbox/fields/' + field.id, {
      archive: true,
      revision: field.revision,
    })
    await api.put('/api/inbox/workflows', { enabled: feature })
  }
})
