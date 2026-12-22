import { expect, it } from 'vitest'
import { navigationChildIsActive } from './navigation'

it('keeps detail pages in their section without matching neighbouring prefixes', () => {
  expect(
    navigationChildIsActive(
      '/settings/canned-responses/synthetic',
      '/settings/canned-responses',
    ),
  ).toBe(true)
  expect(
    navigationChildIsActive(
      '/settings/canned-responses/new',
      '/settings/canned-responses',
    ),
  ).toBe(true)
  expect(
    navigationChildIsActive(
      '/settings/canned-responses-old',
      '/settings/canned-responses',
    ),
  ).toBe(false)
  expect(
    navigationChildIsActive('/settings/canned-responses', '/settings'),
  ).toBe(false)
  expect(navigationChildIsActive('/settings', '/settings')).toBe(true)
})
