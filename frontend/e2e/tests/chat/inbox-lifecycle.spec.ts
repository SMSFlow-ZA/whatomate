import { expect, test } from '@playwright/test'
import {
  expectCaseStatus,
  chooseCaseStatus,
} from '../../helpers/inbox-case-controls'
import { ApiHelper } from '../../helpers/api'
import { createTestScope } from '../../framework'

test('starts, snoozes and resolves a case inside the chat thread', async ({
  page,
  request,
}, testInfo) => {
  const scope = createTestScope('inbox-lifecycle')
  const api = new ApiHelper(request)
  await api.loginAsAdmin()
  const before = await api.get('/api/inbox/workflows')
  expect(before.ok()).toBeTruthy()
  const wasEnabled = (await before.json()).data.enabled
  const account = await api.createWhatsAppAccount({
    name: scope.name('inbox'),
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000001',
    access_token: 'local-test-fixture',
  })
  const contact = await api.createContact(scope.phone(), scope.name('customer'))
  try {
    expect(
      (await api.put('/api/inbox/workflows', { enabled: true })).ok(),
    ).toBeTruthy()
    const profile = await api.get('/api/me')
    expect(profile.ok()).toBeTruthy()
    const { data: user } = await profile.json()
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      user,
    )
    await page.goto(
      '/chat/' +
        contact.id +
        '?inbox_account=' +
        encodeURIComponent(account.name),
    )
    await page.getByRole('button', { name: 'Start case' }).click()
    const priority = page.getByRole('combobox', { name: 'Case priority' })
    await expectCaseStatus(page, 'open')
    await priority.click()
    await page.getByRole('option', { name: 'Urgent', exact: true }).click()
    await expect(priority).toHaveText('Urgent')
    await chooseCaseStatus(page, 'snoozed')
    const tomorrow = new Date(Date.now() + 48 * 60 * 60 * 1000)
    const localDate = new Date(
      tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000,
    )
      .toISOString()
      .slice(0, 16)
    await page.getByLabel('Snooze until').fill(localDate)
    await page.getByRole('button', { name: 'Snooze case', exact: true }).click()
    await expectCaseStatus(page, 'snoozed')
    if (process.env.INBOX_CAPTURE)
      await page.screenshot({
        path: testInfo.outputPath('inbox-case-desktop.png'),
      })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Resolve case', exact: true })
      .click()
    await expectCaseStatus(page, 'resolved')
    if (process.env.INBOX_CAPTURE)
      await page.screenshot({
        path: testInfo.outputPath('inbox-case-mobile.png'),
      })
    await page
      .getByRole('button', { name: 'Start new case', exact: true })
      .click()
    await expectCaseStatus(page, 'open')
  } finally {
    await api.put('/api/inbox/workflows', { enabled: wasEnabled })
    await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
  }
})
