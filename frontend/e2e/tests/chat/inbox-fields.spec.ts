import { expect, test } from '@playwright/test'
import { createInboxTestContext } from '../../helpers/inbox'
import { createTestScope } from '../../framework'

test('assigned agents can complete required case fields without rule administration access', async ({
  page,
  request,
}, testInfo) => {
  page.setDefaultTimeout(12000)
  const scope = createTestScope('inbox-agent-fields')
  const { api, admin, roles } = await createInboxTestContext(request, scope)
  const before = (await (await api.get('/api/inbox/workflows')).json()).data
    .enabled
  const account = await api.createWhatsAppAccount({
    name: scope.name('inbox'),
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000006',
    access_token: 'local-fixture-no-send',
  })
  const contact = await api.createContact(scope.phone(), scope.name('customer'))
  const label = scope.name('Reference')
  const definition = await api.post('/api/inbox/fields', {
    label,
    key: 'agent_reference_' + Date.now(),
    scope: 'case',
    kind: 'text',
    required_on_resolve: true,
  })
  expect(definition.ok()).toBeTruthy()
  const field = (await definition.json()).data.definition.id
  const thread = '/api/inbox/accounts/' + account.id + '/contacts/' + contact.id
  try {
    expect(
      (await api.put('/api/inbox/workflows', { enabled: true })).ok(),
    ).toBeTruthy()
    const role = roles.find(item => item.name === 'agent')
    expect(role).toBeTruthy()
    const agent = await api.createUser({
      email: scope.email('agent'), password: 'InboxAgent123!',
      full_name: scope.name('agent'), role_id: role!.id,
    })
    const opened = await api.put(thread, { status: 'open', priority: 'normal' })
    const current = (await opened.json()).data.case
    const assignment = await api.post('/api/inbox/cases/bulk', {
      action: 'assign',
      items: [{ id: current.id, version: current.version }],
      assignee_id: agent.id,
    })
    expect((await assignment.json()).data.results[0].result).toBe('updated')
    await api.login(agent.email, 'InboxAgent123!')
    const profile = (await (await api.get('/api/me')).json()).data
    expect(
      (await api.get('/api/inbox/workflow-definitions?kind=rule')).status(),
    ).toBe(403)
    expect(
      (await api.put('/api/inbox/automation', { enabled: true })).status(),
    ).toBe(403)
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
        account.id,
    )
    await page.getByRole('button', { name: 'Contact info', exact: true }).click()
    const input = page.locator('#field-input-' + field)
    await expect(input).toBeEditable()
    await input.fill('DEMO-AGENT-REFERENCE')
    const row = page.locator('li').filter({ has: input })
    await row.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(
      row.getByRole('button', { name: 'Save', exact: true }),
    ).toBeHidden()
    const persisted = (await (await api.get(thread + '/fields')).json()).data
    expect(JSON.stringify(persisted)).toContain('DEMO-AGENT-REFERENCE')
    if (process.env.INBOX_CAPTURE) {
      await expect(page.getByText('Complete the required custom fields before resolving this case.', { exact: true })).toBeHidden()
      await page.setViewportSize({ width: 1680, height: 945 })
      await page.screenshot({
        path: testInfo.outputPath('inbox-assigned-agent-required-fields.png'),
        animations: 'disabled',
      })
      await page.setViewportSize({ width: 1280, height: 720 })
    }
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    const resolution = page.getByRole('dialog', { name: 'Resolve this case?', exact: true })
    await resolution.getByRole('button', { name: 'Resolve case', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Start new case', exact: true })).toBeVisible()
    expect((await (await api.get(thread)).json()).data.case.status).toBe('resolved')
    expect(
      (await (await api.get('/api/inbox/automation')).json()).data.enabled,
    ).toBe(false)
  } finally {
    await api.login(admin.email, admin.password)
    await api.put('/api/inbox/fields/' + field, { archive: true })
    await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
    await api.put('/api/inbox/workflows', { enabled: before })
  }
})

test('authors and archives a typed field through the native settings interface', async ({ page, request }, testInfo) => {
  const scope = createTestScope('inbox-field-editor')
  const { api } = await createInboxTestContext(request, scope)
  const before = (await (await api.get('/api/inbox/workflows')).json()).data.enabled
  let identity = ''
  const label = 'E2E Ticket reference'
  async function capture(name: string) {
    if (!process.env.INBOX_CAPTURE) return
    await expect(page.getByText('Settings saved', { exact: true })).toBeHidden()
    await page.screenshot({ path: testInfo.outputPath(name + '-desktop.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: testInfo.outputPath(name + '-mobile.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1280, height: 720 })
  }
  try {
    expect((await api.put('/api/inbox/workflows', { enabled: true })).ok()).toBeTruthy()
    const profile = (await (await api.get('/api/me')).json()).data
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), profile)
    await page.goto('/settings/custom-fields')
    await page.getByRole('button', { name: 'New field', exact: true }).first().click()
    const form = page.locator('#inbox-field-editor')
    await form.getByRole('textbox', { name: 'Field label', exact: true }).fill(label)
    await form.getByRole('checkbox', { name: 'Advanced: edit the generated field key', exact: true }).check()
    await form.getByRole('textbox', { name: 'Field key', exact: true }).fill('ticket_reference')
    await form.getByRole('combobox', { name: 'Applies to', exact: true }).selectOption('case')
    await form.getByRole('combobox', { name: 'Field type', exact: true }).selectOption('text')
    await form.getByRole('combobox', { name: 'Requirement', exact: true }).selectOption('always')
    await capture('inbox-field-editor')
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === '/api/inbox/fields' && r.request().method() === 'POST')
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    const response = await saved
    expect(response.ok()).toBeTruthy()
    identity = (await response.json()).data.definition.id
    await expect(page.getByText(label, { exact: true })).toBeVisible()
    await capture('inbox-fields')
    await page.getByRole('button', { name: 'Archive field ' + label, exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Archive field', exact: true }).click()
    await page.getByRole('tab', { name: 'Archived', exact: true }).click()
    await expect(page.getByText(label, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Archive field ' + label, exact: true })).toHaveCount(0)
  } finally {
    if (identity) await api.put('/api/inbox/fields/' + identity, { archive: true })
    await api.put('/api/inbox/workflows', { enabled: before })
  }
})
