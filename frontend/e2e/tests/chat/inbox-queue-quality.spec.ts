import { expect, test } from '@playwright/test'
import { createInboxTestContext } from '../../helpers/inbox'
import { createTestScope } from '../../framework'

test('filters queues, saves a view, and reviews a bulk resolve', async ({
  page,
  request,
}, testInfo) => {
  const scope = createTestScope('inbox-queues')
  const { api } = await createInboxTestContext(request, scope)
  const before = await api.get('/api/inbox/workflows')
  expect(before.ok()).toBeTruthy()
  const wasEnabled = (await before.json()).data.enabled
  const account = await api.createWhatsAppAccount({
    name: scope.name('inbox'),
    phone_id: scope.phone().replace(/\D/g, ''),
    business_id: '100000000002',
    access_token: 'local-test-fixture',
  })
  const names = ['E2E Example customer A', 'E2E Example customer B']
  const contacts = [
    await api.createContact(scope.phone(), names[0]),
    await api.createContact(scope.phone(), names[1]),
  ]
  const viewName = scope.name('saved')
  try {
    expect(
      (await api.put('/api/inbox/workflows', { enabled: true })).ok(),
    ).toBeTruthy()
    for (const contact of contacts) {
      const path =
        '/api/inbox/accounts/' + account.id + '/contacts/' + contact.id
      expect(
        (await api.put(path, { status: 'open', priority: 'urgent' })).ok(),
      ).toBeTruthy()
    }
    const profile = await api.get('/api/me')
    expect(profile.ok()).toBeTruthy()
    const { data: user } = await profile.json()
    await page.context().addCookies((await request.storageState()).cookies)
    await page.addInitScript(
      (user) => localStorage.setItem('user', JSON.stringify(user)),
      user,
    )
    await page.goto('/chat')
    await page.getByRole('button', { name: 'Queues', exact: true }).click()
    await page.getByRole('button', { name: /^Unassigned/ }).click()
    await page.getByRole('button', { name: /^Filters/ }).click()
    await page
      .getByRole('combobox', { name: 'WhatsApp account', exact: true })
      .selectOption(account.id)
    if (process.env.INBOX_CAPTURE) await page.screenshot({ path: testInfo.outputPath('inbox-queues-filters-desktop.png'), animations: 'disabled' })
    await expect.poll(async () => { const box=await page.locator('[popover]:popover-open').boundingBox();return !!box && box.y>=0 && box.x>=0 && box.y+box.height<=720 }).toBeTruthy()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Saved views', exact: true }).click()
    await page.getByRole('textbox', { name: 'View name' }).fill(viewName)
    await page.getByRole('button', { name: 'Save view', exact: true }).click()
    await expect(
      page
        .getByRole('combobox', { name: 'Choose a saved view' })
        .locator('option:checked'),
    ).toHaveText(viewName)
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByRole('textbox', { name: 'View name' }).fill(viewName + '-renamed')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Choose a saved view' }).locator('option:checked')).toHaveText(viewName + '-renamed')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('textbox', { name: 'View name' })).toBeHidden()
    await page.reload()
    await expect(page.getByRole('checkbox', { name: 'Select case for ' + names[0] })).toBeVisible()


    if (process.env.INBOX_CAPTURE) {
      const viewport = page.viewportSize()
      await page.screenshot({ path: testInfo.outputPath('inbox-queues-desktop.png'), animations: 'disabled' })
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.getByRole('checkbox', { name: 'Select case for ' + names[0] })).toBeVisible()
      await expect(page.locator('[data-sidebar-layout]')).not.toHaveAttribute('data-sidebar-open')
      await page.screenshot({ path: testInfo.outputPath('inbox-queues-mobile.png'), animations: 'disabled' })
      await page.getByRole('button', { name: /^Filters/ }).click()
      await expect.poll(async () => { const box=await page.getByRole('dialog', { name: 'Filter cases', exact: true }).boundingBox();return !!box && box.y>=0 && box.x>=0 && box.x+box.width<=390 && box.y+box.height<=844 }).toBeTruthy()
      await page.screenshot({ path: testInfo.outputPath('inbox-queues-filters-mobile.png'), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
      await page.screenshot({ path: testInfo.outputPath('inbox-queues-mobile-dark.png'), animations: 'disabled' })
      await page.emulateMedia({ colorScheme: 'light' })
      if (viewport) await page.setViewportSize(viewport)
    }

    for (const name of names)
      await page
        .getByRole('checkbox', { name: 'Select case for ' + name })
        .check()
    await page.getByRole('button', { name: 'Bulk actions', exact: true }).click()
    await page.getByRole('dialog', { name: 'Bulk actions', exact: true }).getByRole('button', { name: 'Resolve', exact: true }).click()
    const review = page.getByRole('dialog', { name: 'Review changes to 2 cases', exact: true })
    await expect(review).toBeVisible()
    for (const name of names) await expect(review.getByText(name, { exact: true })).toBeVisible()
    await expect(review.getByText(account.name, { exact: true })).toHaveCount(2)
    if (process.env.INBOX_CAPTURE) await page.screenshot({ path: testInfo.outputPath('inbox-queue-review.png'), animations: 'disabled' })
    await review.getByRole('button', { name: 'Resolve 2 cases', exact: true }).click()
    const results = page.getByRole('dialog', { name: 'Bulk action results', exact: true })
    await expect(results.getByText('Selected: 2. Updated: 2. Need attention: 0.', { exact: true })).toBeVisible()
    for (const name of names) await expect(results.getByText(name, { exact: true })).toBeVisible()
    await results.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(results).not.toBeVisible()
    await expect(page.getByText('No cases match these filters.')).toBeVisible()
  } finally {
    const views = await api.get('/api/inbox/views')
    if (views.ok()) {
      const saved = (await views.json()).data.views.find(
        (item: { name: string }) => item.name === viewName || item.name === viewName + '-renamed',
      )
      if (saved) await api.del('/api/inbox/views/' + saved.id)
    }
    await api.put('/api/inbox/workflows', { enabled: wasEnabled })
    for (const contact of contacts) await api.del('/api/contacts/' + contact.id)
    await api.del('/api/accounts/' + account.id)
  }
})
