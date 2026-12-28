import { expect, test } from '@playwright/test'
import { createInboxTestContext } from '../../helpers/inbox'
import { createTestScope } from '../../framework'

test('reviews limits and read-only workload, rejecting an over-capacity assignment', async ({ page, request }, testInfo) => {
  test.setTimeout(90000)
  const scope = createTestScope('inbox-capacity')
  const { api, roles } = await createInboxTestContext(request, scope)
  const before = (await (await api.get('/api/inbox/workflows')).json()).data.enabled
  const account = await api.createWhatsAppAccount({ name: scope.name('support'), phone_id: scope.phone().replace(/\D/g, ''), business_id: '100000000018', access_token: 'synthetic-no-send' })
  const agent = await api.createUser({ email: scope.email('agent'), password: 'CapacityFixture123!', full_name: 'E2E Support agent', role_id: roles.find(r => r.name === 'agent')!.id })
  const teamResponse = await api.post('/api/teams', { name: 'E2E Support team', assignment_strategy: 'manual', is_active: true })
  expect(teamResponse.ok()).toBeTruthy()
  const team = (await teamResponse.json()).data.team
  const contacts: { id: string }[] = []
  try {
    expect((await api.post('/api/teams/' + team.id + '/members', { user_id: agent.id, role: 'agent' })).ok()).toBeTruthy()
    expect((await api.put('/api/inbox/workflows', { enabled: true })).ok()).toBeTruthy()
    const limit = '/api/inbox/teams/' + team.id + '/capacity/' + account.id
    expect((await api.put(limit, { agent_id: agent.id, max_active: 1 })).ok()).toBeTruthy()
    for (let index = 0; index < 2; index++) {
      const contact = await api.createContact(scope.phone(), 'E2E Capacity customer ' + index)
      contacts.push(contact)
      const opened = await api.put('/api/inbox/accounts/' + account.id + '/contacts/' + contact.id, { status: 'open', priority: 'normal' })
      expect(opened.ok()).toBeTruthy()
      const current = (await opened.json()).data.case
      const assigned = await api.post('/api/inbox/cases/bulk', { action: 'assign', assignee_id: agent.id, items: [{ id: current.id, version: current.version }] })
      expect((await assigned.json()).data.results[0].result).toBe(index === 0 ? 'updated' : 'capacity')
    }
    const profile = (await (await api.get('/api/me')).json()).data
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(user => localStorage.setItem('user', JSON.stringify(user)), profile)
    await page.goto('/settings/teams/' + team.id)
    const panel = page.getByRole('region',{name:'Inbox workload',exact:true})
    await panel.getByRole('combobox', { name: 'WhatsApp account', exact: true }).selectOption(account.id)
    const input = panel.getByRole('spinbutton', { name: 'Case limit for E2E Support agent', exact: true })
    await expect(input).toHaveValue('1')
    await input.fill('2')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(input).toHaveValue('2')
    await expect.poll(async () => (await (await api.get(limit)).json()).data.agents[0].max_active).toBe(2)
    const presets=panel.locator('.inbox-capacity-presets')
    await presets.locator('summary').click()
    await presets.getByRole('button',{name:'Add',exact:true}).click()
    const form=panel.locator('form').filter({has:page.getByRole('textbox',{name:'Preset name',exact:true})})
    await form.getByRole('textbox',{name:'Preset name',exact:true}).fill('E2E Four active')
    await form.getByRole('spinbutton').fill('4')
    const saved=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/inbox/capacity-presets'&&response.request().method()==='POST')
    await form.getByRole('button',{name:'Save',exact:true}).click()
    const preset=(await(await saved).json()).data.preset.id
    await presets.getByRole('combobox',{name:'Capacity presets',exact:true}).selectOption(preset)
    await presets.getByRole('button',{name:'Preview and apply',exact:true}).click()
    const review=page.getByRole('dialog',{name:'Preview and apply',exact:true})
    await expect(review.getByText('2 → 4',{exact:true})).toBeVisible()
    await expect(review.getByText('E2E Support team',{exact:true})).toBeVisible()
    await expect(page.getByText('Settings saved',{exact:true})).toBeHidden()
    expect((await(await api.get(limit)).json()).data.agents[0].max_active).toBe(2)
    if(process.env.INBOX_CAPTURE){await page.setViewportSize({width:1680,height:945});await page.screenshot({path:testInfo.outputPath('inbox-capacity-preset-review-desktop.png'),animations:'disabled'});await page.setViewportSize({width:390,height:844});await page.screenshot({path:testInfo.outputPath('inbox-capacity-preset-review-mobile.png'),animations:'disabled'});await page.setViewportSize({width:1280,height:720})}
    await review.getByRole('button',{name:'Apply changes',exact:true}).click()
    await expect(review).not.toBeVisible()
    await expect(input).toHaveValue('4')
    if (process.env.INBOX_CAPTURE) {
      await expect(page.getByText('Settings saved', { exact: true })).toBeHidden()
      await panel.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath('inbox-capacity-desktop.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 390, height: 844 })
      await panel.scrollIntoViewIfNeeded()
      await page.screenshot({ path: testInfo.outputPath('inbox-capacity-mobile.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 1280, height: 720 })
    }
    await page.goto('/analytics/agents')
    await expect(page.getByRole('tab',{name:'Workload',exact:true})).toHaveCount(0)
    await page.getByRole('tab', { name: 'Live inbox', exact: true }).click()
    await page.getByRole('tab',{name:'Agent workload',exact:true}).click()
    await expect(page.getByRole('tab', { name: 'Performance overview', exact: true })).toBeVisible()
    await expect(page.locator('.inbox-workload-row').getByText('E2E Support agent',{exact:true})).toBeVisible()
    await expect(page.getByRole('spinbutton')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Team settings', exact: true })).toHaveAttribute('href', '/settings/teams/' + team.id)
    if (process.env.INBOX_CAPTURE) {
      await page.screenshot({ path: testInfo.outputPath('inbox-supervisor-workload-desktop.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: testInfo.outputPath('inbox-supervisor-workload-mobile.png'), animations: 'disabled' })
    }
    await api.del('/api/inbox/capacity-presets/'+preset)
    expect((await (await api.get('/api/inbox/automation')).json()).data.enabled).toBe(false)
  } finally {
    for (const contact of contacts) await api.del('/api/contacts/' + contact.id)
    await api.del('/api/teams/' + team.id)
    await api.del('/api/accounts/' + account.id)
    await api.put('/api/inbox/workflows', { enabled: before })
  }
})
