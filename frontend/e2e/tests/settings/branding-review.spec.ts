import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { ApiHelper } from '../../helpers/api'
import { inboxContrast } from '../../helpers/inbox-contrast'

test.use({ actionTimeout: 12000 })
test.describe.configure({ mode: 'serial' })

async function image(page: Page, size = 64, colour = '#6750A4') {
  return Buffer.from(
    await page.evaluate(
      ({ size, colour }) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const context = canvas.getContext('2d')!
        context.fillStyle = colour
        context.fillRect(0, 0, size, size)
        context.fillStyle = '#ffffff'
        context.font = `bold ${size / 2}px sans-serif`
        context.fillText('R', size / 4, size * 0.7)
        return canvas.toDataURL('image/png').split(',')[1]!
      },
      { size, colour },
    ),
    'base64',
  )
}

async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  selector = '.brand-editor',
) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 950 : 1050 })
      await page.evaluate((theme) => {
        document.documentElement.classList.toggle('light', theme === 'light')
        document.documentElement.classList.toggle('dark', theme === 'dark')
      }, theme)
      await page.locator(selector).first().scrollIntoViewIfNeeded()
      await page.evaluate(() => {
        for (const a of document.getAnimations()) {
          try {
            a.finish()
          } catch {
            /* infinite spinner */
          }
        }
      })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
      if (width === 390) {
        const targets = await page
          .locator(
            '.brand-editor button,.brand-editor input:not([type=file]):not([type=checkbox]),.brand-editor label:has(input[type=checkbox]),.brand-login button,.brand-login input,[role=alertdialog] button',
          )
          .evaluateAll((elements) =>
            elements
              .filter((el) => el.getClientRects().length > 0)
              .map((el) => ({
                name: el.id || el.textContent?.trim(),
                height: el.getBoundingClientRect().height,
              })),
          )
        expect(targets.filter((el) => el.height < 43.9)).toEqual([])
      }
      // Scope the existing contrast measurement to the branding feature.
      await page
        .locator(selector)
        .first()
        .evaluate((el) => el.classList.add('inbox-ui'))
      const contrast = await inboxContrast(
        page,
        true,
        false,
        '.inbox-ui p,.inbox-ui label,.inbox-ui button,.inbox-ui h2,.inbox-ui h3,.inbox-ui article span,.brand-login span',
      )
      expect(contrast.filter((x) => x.ratio + 0.01 < x.minimum)).toEqual([])
      await info.attach(`${name}-${theme}-${width}-contrast`, {
        body: JSON.stringify(contrast),
        contentType: 'application/json',
      })
      await page.screenshot({
        path: info.outputPath(`${name}-${theme}-${width}.png`),
        animations: 'disabled',
      })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1050 })
}

test('publishes branding atomically, protects stale edits and renders both themes on mobile', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240000)
  expect(new URL(process.env.BASE_URL!).hostname).toBe('127.0.0.1')
  const api = new ApiHelper(page.request)
  await api.loginAsAdmin()
  const me = (await (await api.get('/api/me')).json()).data
  await page.addInitScript(
    (user) => localStorage.setItem('user', JSON.stringify(user)),
    me,
  )
  await page.goto('/settings/branding')
  await expect(page.getByLabel('Display name', { exact: true })).toBeEnabled()
  if ((await (await page.request.get('/api/branding')).json()).data.custom) {
    await page
      .getByRole('button', { name: 'Reset to SMSFlow defaults', exact: true })
      .click()
    await page
      .getByRole('button', { name: 'Reset branding', exact: true })
      .click()
    await expect(
      page.getByText('Default SMSFlow branding restored.'),
    ).toBeVisible()
  }
  const original = (await (await page.request.get('/api/branding')).json()).data
  expect(original.display_name).toBe('SMSFlow')
  expect(Object.keys(original).sort()).toEqual(
    [
      'accent_color',
      'custom',
      'default_display_name',
      'default_favicon_url',
      'default_logo_url',
      'display_name',
      'favicon_url',
      'logo_url',
      'revision',
    ].sort(),
  )
  await capture(page, info, '01-default-editor')

  const peerContext = await browser.newContext({
    baseURL: process.env.BASE_URL,
    ignoreHTTPSErrors: true,
  })
  const peer = await peerContext.newPage()
  await peerContext.addCookies((await page.context().storageState()).cookies)
  await peer.addInitScript(
    (user) => localStorage.setItem('user', JSON.stringify(user)),
    me,
  )
  await peer.goto('/settings/branding')
  await expect(peer.getByLabel('Display name', { exact: true })).toBeEnabled()
  const filename =
    'synthetic-review-logo-with-a-long-file-name-for-mobile-layout.png'
  const png = await image(page)
  await page.getByLabel('Display name', { exact: true }).fill('Review Studio')
  await page
    .getByLabel('Primary accent colour', { exact: true })
    .fill('#6750A4')
  await page
    .locator('#brand-logo')
    .setInputFiles({ name: filename, mimeType: 'image/png', buffer: png })
  await expect(
    page.getByText(`Selected: ${filename}`, { exact: true }),
  ).toBeVisible()
  await page.locator('#brand-favicon').setInputFiles({
    name: 'review-icon.png',
    mimeType: 'image/png',
    buffer: png,
  })
  await expect(
    page.getByRole('button', { name: 'Save branding', exact: true }),
  ).toBeEnabled()
  expect(
    (await (await page.request.get('/api/branding')).json()).data.display_name,
  ).toBe('SMSFlow')
  expect(await peer.title()).toBe('SMSFlow')
  await capture(page, info, '02-unsaved-preview')
  await capture(
    page,
    info,
    '02b-preview-detail',
    '[aria-labelledby=branding-preview-title]',
  )
  await page.getByRole('button', { name: 'Save branding', exact: true }).click()
  await expect(
    page.getByText(
      'Branding published. Other sessions receive it on their next page load.',
    ),
  ).toBeVisible()
  await expect(page).toHaveTitle('Review Studio')
  expect(await page.locator('#brand-logo').inputValue()).toBe('')
  const published = (await (await page.request.get('/api/branding')).json())
    .data
  expect(published.revision).not.toBe(original.revision)
  expect((await page.request.get(published.logo_url)).status()).toBe(200)
  expect(
    (await page.request.get(published.favicon_url)).headers()['content-type'],
  ).toContain('image/png')
  await expect(page.locator('link[rel=icon]')).toHaveAttribute(
    'href',
    published.favicon_url,
  )

  await peer
    .getByLabel('Display name', { exact: true })
    .fill('My unsaved concurrent edits')
  await peer.getByRole('button', { name: 'Save branding', exact: true }).click()
  await expect(peer.getByRole('alert')).toContainText(
    'Branding changed in another session',
  )
  await expect(peer.getByRole('alert')).toBeInViewport()
  await expect(peer.getByLabel('Display name', { exact: true })).toHaveValue(
    'My unsaved concurrent edits',
  )
  expect(
    (await (await peer.request.get('/api/branding')).json()).data.revision,
  ).toBe(published.revision)
  await capture(peer, info, '03-concurrent-edit-protection')
  await peer.getByRole('button', { name: 'Reload published branding' }).click()
  await expect(peer.getByRole('alertdialog')).toBeVisible()
  await peer
    .getByRole('button', { name: 'Discard changes', exact: true })
    .last()
    .click()
  await expect(peer.getByLabel('Display name', { exact: true })).toHaveValue(
    'Review Studio',
  )
  await peerContext.close()

  await page.getByLabel('Use the default favicon').check()
  await expect(
    page.getByRole('img', { name: 'Browser icon preview' }).first(),
  ).toHaveAttribute('src', published.default_favicon_url)
  await page.getByRole('button', { name: 'Save branding', exact: true }).click()
  await expect(
    page.getByText(
      'Branding published. Other sessions receive it on their next page load.',
    ),
  ).toBeVisible()
  const iconOnly = (await (await page.request.get('/api/branding')).json()).data
  expect(iconOnly.logo_url).toBe(published.logo_url)
  expect(iconOnly.favicon_url).toBe(published.default_favicon_url)

  for (const accent of [
    '#ffffff',
    '#000000',
    '#ff0000',
    '#ffaa00',
    '#00ff00',
    '#073756',
    '#6750A4',
    '#00AEEF',
  ]) {
    await page.getByLabel('Primary accent colour', { exact: true }).fill(accent)
    await page
      .locator('article[aria-label="light branding preview"]')
      .evaluate((el) => el.classList.add('inbox-ui'))
    await page
      .locator('article[aria-label="dark branding preview"]')
      .evaluate((el) => el.classList.add('inbox-ui'))
    const previewContrast = await inboxContrast(
      page,
      true,
      false,
      'article[aria-label$="branding preview"] p,article[aria-label$="branding preview"] span',
    )
    expect(previewContrast.filter((x) => x.ratio + 0.01 < x.minimum)).toEqual(
      [],
    )
  }
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .last()
    .click()

  // Backend rejects unsupported, malformed, excessive and oversized input.
  const csrf = (await page.context().cookies()).find(
    (c) => c.name === 'whm_csrf',
  )!.value
  const submit = (file: Buffer, mimeType: string, name = 'invalid.png') =>
    page.request.put('/api/branding', {
      headers: { 'X-CSRF-Token': csrf },
      multipart: {
        display_name: 'Review Studio',
        accent_color: '#6750A4',
        logo: { name, mimeType, buffer: file },
      },
    })
  expect(
    (
      await submit(Buffer.from('<svg/>'), 'image/svg+xml', 'invalid.svg')
    ).status(),
  ).toBe(400)
  expect((await submit(Buffer.from('invalid'), 'image/png')).status()).toBe(400)
  expect(
    (await submit(Buffer.alloc(2 * 1024 * 1024 + 1), 'image/png')).status(),
  ).toBe(400)
  expect((await submit(await image(page, 2049), 'image/png')).status()).toBe(
    400,
  )
  expect(
    (await (await page.request.get('/api/branding')).json()).data.revision,
  ).toBe(iconOnly.revision)

  await page.locator('#brand-logo').setInputFiles({
    name: 'invalid.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg/>'),
  })
  await expect(page.locator('#brand-logo-error')).toContainText(
    'Choose a PNG or JPEG',
  )
  await page.getByLabel('Display name', { exact: true }).fill('')
  await page.getByRole('button', { name: 'Save branding', exact: true }).click()
  await expect(page.getByLabel('Display name', { exact: true })).toBeFocused()
  await capture(page, info, '04-inline-validation')
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .last()
    .click()

  // A known quota rejection leaves the draft intact and the published assets available.
  await page.route('**/api/branding', async (route) => {
    if (route.request().method() === 'PUT')
      await route.fulfill({
        status: 409,
        json: {
          message: 'Storage allowance reached',
          data: { code: 'plan_limit_reached' },
        },
      })
    else await route.continue()
  })
  await page
    .getByLabel('Display name', { exact: true })
    .fill('Retained after storage error')
  await page.getByRole('button', { name: 'Save branding', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(
    'Storage allowance reached',
  )
  await expect(page.getByLabel('Display name', { exact: true })).toHaveValue(
    'Retained after storage error',
  )
  await capture(page, info, '05-storage-recovery')
  await page.unroute('**/api/branding')
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .last()
    .click()

  const publicContext = await browser.newContext({
    baseURL: process.env.BASE_URL,
    ignoreHTTPSErrors: true,
  })
  const login = await publicContext.newPage()
  await login.route('**/api/auth/sso/providers', (route) =>
    route.fulfill({
      json: {
        data: [
          { provider: 'microsoft', name: 'Microsoft' },
          { provider: 'facebook', name: 'Facebook' },
        ],
      },
    }),
  )
  await login.goto('/login')
  await expect(login).toHaveTitle('Review Studio')
  await expect(login.getByRole('button', { name: /Microsoft/ })).toBeVisible()
  await expect(login.getByRole('button', { name: /Facebook/ })).toBeVisible()
  await expect(login.getByRole('link', { name: /forgot/i })).toHaveCount(0)
  expect(
    (
      await publicContext.request.put('/api/branding', {
        multipart: { display_name: 'Denied', accent_color: '#000000' },
      })
    ).status(),
  ).toBeGreaterThanOrEqual(400)
  await capture(login, info, '06-published-login', '.brand-login')
  await publicContext.close()

  await page
    .getByRole('button', { name: 'Reset to SMSFlow defaults', exact: true })
    .click()
  await expect(page.getByRole('alertdialog')).toContainText(
    'Organization, WhatsApp, sign-in, theme and billing settings stay the same',
  )
  await capture(page, info, '07-reset-confirmation', '[role=alertdialog]')
  await page.getByRole('button', { name: 'Keep my branding' }).click()
  await expect(
    page.getByRole('button', {
      name: 'Reset to SMSFlow defaults',
      exact: true,
    }),
  ).toBeFocused()
  await page
    .getByRole('button', { name: 'Reset to SMSFlow defaults', exact: true })
    .click()
  await page
    .getByRole('button', { name: 'Reset branding', exact: true })
    .click()
  await expect(
    page.getByText('Default SMSFlow branding restored.'),
  ).toBeVisible()
  expect(
    (await (await page.request.get('/api/branding')).json()).data.custom,
  ).toBe(false)
  expect((await (await api.get('/api/me')).json()).data.organization_id).toBe(
    me.organization_id,
  )
  await capture(
    page,
    info,
    '08-restored-defaults',
    '.brand-editor [role=status]',
  )
})

test('recovers public branding reads and prevents ordinary agents editing', async ({
  page,
  browser,
}) => {
  await page.route('**/api/branding', (route) => route.abort())
  await page.goto('/login')
  await expect(
    page.getByText(
      'Workspace branding could not be refreshed. You can still sign in.',
    ),
  ).toBeVisible()
  await expect(page).toHaveTitle('SMSFlow')
  await page.unroute('**/api/branding')
  await page.getByRole('button', { name: 'Refresh workspace branding' }).click()
  await expect(
    page.getByText(
      'Workspace branding could not be refreshed. You can still sign in.',
    ),
  ).toHaveCount(0)
  const staff = await browser.newContext({
    baseURL: process.env.BASE_URL,
    ignoreHTTPSErrors: true,
  })
  const api = new ApiHelper(staff.request)
  await api.login('agent@test.com', 'password')
  const csrf = (await staff.cookies()).find((c) => c.name === 'whm_csrf')!.value
  const response = await staff.request.put('/api/branding', {
    headers: { 'X-CSRF-Token': csrf },
    multipart: { display_name: 'Denied', accent_color: '#123456' },
  })
  expect(response.status()).toBe(403)
  expect(
    (
      await staff.request.delete('/api/branding', {
        headers: { 'X-CSRF-Token': csrf },
      })
    ).status(),
  ).toBe(403)
  expect(
    (await (await staff.request.get('/api/branding')).json()).data.display_name,
  ).toBe('SMSFlow')
  await staff.close()
})
