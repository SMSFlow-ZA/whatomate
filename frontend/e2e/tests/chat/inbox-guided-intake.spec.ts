import { randomUUID } from 'node:crypto'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { Client } from 'pg'
import { ApiHelper } from '../../helpers/api'
import { createTestScope } from '../../framework'
import { inboxContrast } from '../../helpers/inbox-contrast'

function ownedDatabase() {
  const value = process.env.TEST_DATABASE_URL
  if (!value)
    throw new Error('An explicitly owned disposable database is required')
  const url = new URL(value)
  expect(['fixture', 'whatomate_test']).toContain(url.pathname.slice(1))
  expect(
    url.hostname.startsWith('whatomate-inbox-') ||
      ['localhost', '127.0.0.1'].includes(url.hostname),
  ).toBe(true)
  expect(['localhost', '127.0.0.1']).toContain(
    new URL(process.env.BASE_URL!).hostname,
  )
  return value
}

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  target?: string,
) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 1000 : 1200 })
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('light', theme === 'light')
        document.documentElement.classList.toggle('dark', theme === 'dark')
      }, theme)
      await page.evaluate(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        )
        for (const animation of document.getAnimations()) {
          if (
            Number.isFinite(
              Number(animation.effect?.getComputedTiming().endTime),
            )
          ) {
            try {
              animation.finish()
            } catch {
              /* Non-document timelines are ignored. */
            }
          }
        }
      })
      if (target) await page.locator(target).scrollIntoViewIfNeeded()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      if (width === 390) {
        const sizes = await page
          .locator(
            '.inbox-intake button:visible, .inbox-resolution-dialog button:visible',
          )
          .evaluateAll((buttons) =>
            buttons.map((button) => ({
              label:
                button.textContent?.trim() || button.getAttribute('aria-label'),
              width: button.getBoundingClientRect().width,
              height: button.getBoundingClientRect().height,
            })),
          )
        expect(
          sizes.filter((button) => button.width < 43.9 || button.height < 43.9),
        ).toEqual([])
      }
      const contrast = await inboxContrast(page, true)
      expect(contrast.filter((item) => item.ratio < item.minimum)).toEqual([])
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
}

test('configures disabled guided intake with clear consent, validation and recoverable saves', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180000)
  const sql = new Client({ connectionString: ownedDatabase() })
  await sql.connect()
  const api = new ApiHelper(request)
  await api.loginAsAdmin()
  const workflowBefore = (await (await api.get('/api/inbox/workflows')).json())
    .data.enabled
  expect((await api.put('/api/inbox/workflows', { enabled: true })).ok()).toBe(
    true,
  )
  const profile = (await (await api.get('/api/me')).json()).data
  const result = await api.post('/api/inbox/fields', {
    scope: 'case',
    key: 'review12_reference',
    label: 'Enquiry reference',
    kind: 'text',
    description: 'Synthetic guided-intake review field',
    required_on_resolve: false,
  })
  expect(result.ok()).toBe(true)
  const field = (await result.json()).data.definition
  try {
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto('/settings/custom-fields')
    await page.getByRole('tab', { name: 'Guided intake', exact: true }).click()
    await expect(
      page.getByText('New intake mappings start disabled.', { exact: false }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'No intake mappings', exact: true }),
    ).toBeVisible()
    await capture(page, info, 'intake-list')
    await page.locator('#intake-new-mapping').click()
    await expect(
      page.getByRole('heading', { name: 'New intake mapping', exact: true }),
    ).toBeFocused()
    await expect(
      page.getByText('At least one answer mapping is required.', {
        exact: true,
      }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Save', exact: true }),
    ).toBeDisabled()
    await page
      .getByRole('textbox', { name: 'Name', exact: true })
      .fill('Order enquiry intake')
    await page
      .getByRole('textbox', { name: 'Description', exact: true })
      .fill('Collect an enquiry reference after explicit consent.')
    await capture(page, info, 'intake-editor-empty', '#intake-details-heading')
    await page.locator('#intake-add-answer').click()
    await expect(page.locator('#intake-answer-0')).toBeFocused()
    await page.locator('#intake-answer-0').fill('flow_token')
    await page.locator('#intake-answer-0').press('Tab')
    await page
      .getByRole('combobox', {
        name: 'Answer 1 — destination field',
        exact: true,
      })
      .selectOption(field.id)
    await expect(page.locator('#intake-answer-error-0')).toHaveCount(0)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
    await expect(page.locator('#intake-answer-error-0')).toContainText(
      'flow_token is reserved',
    )
    await page.locator('#intake-answer-0').fill('reference')
    await page
      .getByRole('checkbox', {
        name: 'Flag this answer if it is missing',
        exact: true,
      })
      .check()
    await expect(
      page.getByText('1 of 20 mappings', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('checkbox', {
        name: 'Enable this mapping for configured chatbot steps',
        exact: true,
      }),
    ).toHaveCount(0)
    await capture(
      page,
      info,
      'intake-editor-populated',
      '#intake-answers-heading',
    )
    await capture(
      page,
      info,
      'intake-editor-actions',
      '.intake-form .inbox-form-footer',
    )
    await expect(
      page.getByRole('button', { name: 'Save', exact: true }),
    ).toBeInViewport()
    await expect(
      page.getByRole('button', { name: 'Cancel', exact: true }),
    ).toBeInViewport()
    await page.route(
      '**/api/inbox/intake-mappings',
      (route) =>
        route.request().method() === 'POST'
          ? route.fulfill({
              status: 503,
              json: { message: 'Synthetic temporary failure' },
            })
          : route.continue(),
      { times: 1 },
    )
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText(
      'The mapping could not be saved.',
    )
    await expect(
      page.getByRole('textbox', { name: 'Name', exact: true }),
    ).toHaveValue('Order enquiry intake')
    await capture(page, info, 'intake-save-retry', '.intake-editor-heading')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'Guided intake', exact: true }),
    ).toBeVisible()
    const mappings = (
      await (await api.get('/api/inbox/intake-mappings')).json()
    ).data.mappings
    expect(
      mappings.filter((m: any) => m.name === 'Order enquiry intake'),
    ).toHaveLength(1)
    expect(
      mappings.find((m: any) => m.name === 'Order enquiry intake').enabled,
    ).toBe(false)
    await page
      .getByRole('textbox', { name: 'Find an intake mapping', exact: true })
      .fill('No such mapping')
    await expect(
      page.getByText('Try a different name or clear the search', {
        exact: false,
      }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page
      .getByRole('textbox', { name: 'Description', exact: true })
      .fill('Unsent draft to keep')
    await page
      .getByRole('button', { name: 'Back to guided intake', exact: true })
      .click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Stay', exact: true })
      .click()
    await expect(
      page.getByRole('textbox', { name: 'Description', exact: true }),
    ).toHaveValue('Unsent draft to keep')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Leave', exact: true })
      .click()
    await expect(
      page.locator('.inbox-intake button[id^="intake-edit-"]'),
    ).toBeFocused()
    const held = await sql.query(
      'SELECT inbox_automation_sends_enabled FROM organizations WHERE id=$1',
      [profile.organization_id],
    )
    expect(held.rows[0].inbox_automation_sends_enabled).toBe(false)
    expect(
      (
        await sql.query(
          "SELECT count(*)::int AS n FROM messages WHERE direction='outgoing'",
        )
      ).rows[0].n,
    ).toBe(0)
  } finally {
    await sql.query(
      'DELETE FROM inbox_intake_mappings WHERE organization_id=$1 AND fields @> $2::jsonb',
      [profile.organization_id, JSON.stringify([{ definition_id: field.id }])],
    )
    expect(
      (await api.put('/api/inbox/fields/' + field.id, { archive: true })).ok(),
    ).toBe(true)
    await api.put('/api/inbox/workflows', { enabled: workflowBefore })
    await sql.end()
  }
})

test('reviews conditional requirements and handoff outcomes, resolving atomically with No and zero', async ({
  page,
  request,
}, info) => {
  test.setTimeout(180000)
  const sql = new Client({ connectionString: ownedDatabase() })
  await sql.connect()
  const api = new ApiHelper(request),
    scope = createTestScope('intake-review')
  await api.loginAsAdmin()
  const workflowBefore = (await (await api.get('/api/inbox/workflows')).json())
    .data.enabled
  expect((await api.put('/api/inbox/workflows', { enabled: true })).ok()).toBe(
    true,
  )
  const profile = (await (await api.get('/api/me')).json()).data
  const account = await api.createWhatsAppAccount({
    name: scope.name('review'),
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000012',
    access_token: 'synthetic-do-not-send',
  })
  const contact = await api.createContact(
    scope.phone(),
    'Example customer — intake review',
  )
  const thread = '/api/inbox/accounts/' + account.id + '/contacts/' + contact.id
  const fields: any[] = []
  const bindingId = randomUUID()
  const definitions = [
    {
      scope: 'case',
      key: 'review12_ready',
      label: 'Ready to close',
      kind: 'boolean',
      required_on_resolve: true,
    },
    {
      scope: 'contact',
      key: 'review12_amount',
      label: 'Order amount',
      kind: 'number',
      required_when: {
        account_id: account.id,
        match: 'all',
        predicates: [{ field: 'priority', operator: 'eq', value: 'normal' }],
      },
    },
    {
      scope: 'case',
      key: 'review12_urgent',
      label: 'Specialist reference',
      kind: 'text',
      required_when: {
        account_id: account.id,
        match: 'all',
        predicates: [{ field: 'priority', operator: 'eq', value: 'urgent' }],
      },
    },
    {
      scope: 'case',
      key: 'review12_invalid',
      label: 'Contact link',
      kind: 'url',
    },
    {
      scope: 'case',
      key: 'review12_missing',
      label: 'Order reference',
      kind: 'text',
    },
    {
      scope: 'case',
      key: 'review12_conflict',
      label: 'Delivery instructions',
      kind: 'text',
    },
  ]
  try {
    for (const definition of definitions) {
      const response = await api.post('/api/inbox/fields', {
        ...definition,
        description: 'Synthetic review detail',
        required_on_resolve: definition.required_on_resolve ?? false,
      })
      expect(response.ok()).toBe(true)
      fields.push((await response.json()).data.definition)
    }
    let current = (await (await api.put(thread, { status: 'open' })).json())
      .data.case
    expect(
      (
        await api.post(thread + '/assignment', {
          case_id: current.id,
          version: current.version,
          assignee_id: profile.id,
        })
      ).ok(),
    ).toBe(true)
    await sql.query(
      "INSERT INTO messages(id,organization_id,whats_app_account,contact_id,direction,message_type,content,status,created_at,updated_at) VALUES($1,$2,$3,$4,'incoming','text','Synthetic intake review enquiry','read',NOW(),NOW())",
      [randomUUID(), profile.organization_id, account.name, contact.id],
    )
    await sql.query(
      'UPDATE contacts SET last_message_at=NOW(),last_inbound_at=NOW() WHERE id=$1 AND organization_id=$2',
      [contact.id, profile.organization_id],
    )
    const outcomes = [
      'saved',
      'optional_missing',
      'optional_missing',
      'invalid_value',
      'required_missing',
      'field_changed',
    ]
    await sql.query(
      `INSERT INTO inbox_intake_bindings(id,organization_id,account_id,contact_id,session_id,flow_id,flow_digest,node_id,mapping_id,mapping_revision,snapshots,state,issued_at,expires_at,case_id,outcomes,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,'synthetic-review-fixture','review',$7,1,'[]','applied_with_warnings',NOW(),NOW()+INTERVAL '24 hours',$8,$9,NOW(),NOW())`,
      [
        bindingId,
        profile.organization_id,
        account.id,
        contact.id,
        randomUUID(),
        randomUUID(),
        randomUUID(),
        current.id,
        JSON.stringify(
          fields.map((f, i) => ({ definition_id: f.id, status: outcomes[i] })),
        ),
      ],
    )
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      profile,
    )
    await page.goto('/settings/custom-fields')
    const row = page.getByRole('row').filter({ hasText: 'Order amount' })
    await row.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect(
      page.getByRole('combobox', { name: 'Requirement', exact: true }),
    ).toHaveValue('conditional')
    await capture(
      page,
      info,
      'intake-conditional-editor',
      '#inbox-field-required-help',
    )
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    const chat =
      '/chat/' +
      contact.id +
      '?inbox_account=' +
      encodeURIComponent(account.name) +
      '&inbox_account_id=' +
      account.id +
      '&case_id=' +
      current.id
    await page.goto(chat)
    await expect(
      page.getByRole('button', { name: 'Resolve', exact: true }),
    ).toBeVisible()
    await page
      .getByRole('button', { name: 'Contact Info', exact: true })
      .click()
    const summary = page.getByRole('region', {
      name: 'Guided intake handoff',
      exact: true,
    })
    await expect(
      summary.getByText('A newer edit was preserved', { exact: true }),
    ).toBeVisible()
    await expect(
      summary.getByText('Answer does not match the field type', {
        exact: true,
      }),
    ).toBeVisible()
    await capture(
      page,
      info,
      'intake-handoff',
      'section[aria-label="Guided intake handoff"]',
    )
    await page
      .getByRole('button', { name: 'Close Contact Info', exact: true })
      .click()
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', {
        name: 'Complete required details',
        exact: true,
      }),
    ).toBeVisible()
    await dialog
      .getByRole('combobox', { name: 'Ready to close', exact: true })
      .selectOption('false')
    await dialog
      .getByRole('spinbutton', { name: 'Order amount', exact: true })
      .fill('0')
    await expect(
      dialog.getByText('Specialist reference', { exact: true }),
    ).toHaveCount(0)
    await capture(page, info, 'intake-required-details')
    await page.setViewportSize({ width: 390, height: 480 })
    await dialog
      .getByRole('spinbutton', { name: 'Order amount', exact: true })
      .focus()
    await expect(
      dialog.getByRole('button', { name: 'Save and resolve', exact: true }),
    ).toBeInViewport()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    current = (await (await api.get(thread)).json()).data.case
    expect(current.status).toBe('open')
    expect(
      (
        await sql.query(
          'SELECT count(*)::int AS n FROM inbox_field_values WHERE definition_id=ANY($1::uuid[])',
          [fields.slice(0, 2).map((f) => f.id)],
        )
      ).rows[0].n,
    ).toBe(0)
    await page.setViewportSize({ width: 390, height: 1000 })
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    await dialog
      .getByRole('combobox', { name: 'Ready to close', exact: true })
      .selectOption('false')
    await dialog
      .getByRole('spinbutton', { name: 'Order amount', exact: true })
      .fill('0')
    await dialog
      .getByRole('button', { name: 'Save and resolve', exact: true })
      .click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    current = (await (await api.get(thread)).json()).data.case
    expect(current.status).toBe('resolved')
    const saved = await sql.query(
      'SELECT definition_id,value FROM inbox_field_values WHERE definition_id=ANY($1::uuid[])',
      [fields.slice(0, 2).map((f) => f.id)],
    )
    expect(saved.rows.find((r) => r.definition_id === fields[0].id).value).toBe(
      false,
    )
    expect(saved.rows.find((r) => r.definition_id === fields[1].id).value).toBe(
      0,
    )
    expect(
      (
        await sql.query(
          "SELECT count(*)::int AS n FROM messages WHERE direction='outgoing'",
        )
      ).rows[0].n,
    ).toBe(0)
    expect(
      (
        await sql.query(
          'SELECT inbox_automation_sends_enabled FROM organizations WHERE id=$1',
          [profile.organization_id],
        )
      ).rows[0].inbox_automation_sends_enabled,
    ).toBe(false)
  } finally {
    await sql.query(
      'DELETE FROM inbox_intake_bindings WHERE id=$1 AND organization_id=$2',
      [bindingId, profile.organization_id],
    )
    for (const field of fields)
      expect(
        (
          await api.put('/api/inbox/fields/' + field.id, { archive: true })
        ).ok(),
      ).toBe(true)
    await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
    await api.put('/api/inbox/workflows', { enabled: workflowBefore })
    await sql.end()
  }
})
