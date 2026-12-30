import { describe, expect, it } from 'vitest'
import { canRetryWhatsAppMessage } from './channels'
describe('logical message recovery', () => {
  it.each([
    'waiting',
    'queued',
    'sending',
    'unknown',
    'submitted',
    'delivered',
    'failed',
    'cancelled',
  ])(
    'requires original-message reconciliation when an SMS attempt is %s',
    (status) => {
      expect(
        canRetryWhatsAppMessage({
          status: 'failed',
          channel: 'whatsapp',
          delivery_attempts: [
            { id: 'same-attempt', channel: 'sms', status, is_fallback: true },
          ],
        }),
      ).toBe(false)
    },
  )
  it('retains ordinary failed-WhatsApp retry without introducing SMS retry', () => {
    expect(
      canRetryWhatsAppMessage({ status: 'failed', channel: 'whatsapp' }),
    ).toBe(true)
    expect(canRetryWhatsAppMessage({ status: 'failed', channel: 'sms' })).toBe(
      false,
    )
    expect(
      canRetryWhatsAppMessage({ status: 'delivered', channel: 'whatsapp' }),
    ).toBe(false)
  })
})
