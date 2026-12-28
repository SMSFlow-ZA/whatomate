import { expect, type Page } from '@playwright/test'

const labels = {
  open: 'Open',
  pending: 'Pending',
  waiting_customer: 'Waiting for customer',
  snoozed: 'Snoozed',
  resolved: 'Resolved',
}

// Read the visible case header, including mobile where controls live in a sheet.
// Never infer case state from a hidden/native implementation detail.
export async function expectCaseStatus(
  page: Page,
  status: keyof typeof labels,
) {
  const badge = page.locator(
    '.inbox-case-toolbar .inbox-status-badge[data-status="' + status + '"]',
  )
  await expect(badge).toBeVisible()
  await expect(badge).toHaveText(labels[status])
}

export async function chooseCaseStatus(
  page: Page,
  status: Exclude<keyof typeof labels, 'resolved'>,
) {
  const control = page.getByRole('combobox', {
    name: 'Case status',
    exact: true,
  })
  const mobileControl = page.getByRole('button', {
    name: 'Case controls',
    exact: true,
  })
  await expect(control.or(mobileControl)).toBeVisible()
  if (!(await control.isVisible())) {
    await mobileControl.click()
  }
  await control.click()
  await page
    .getByRole('option', { name: new RegExp('^' + labels[status] + '\\b') })
    .click()
}
