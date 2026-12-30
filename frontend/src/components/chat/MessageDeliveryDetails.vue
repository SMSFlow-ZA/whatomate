<script setup lang="ts">
import type { DeliveryAttempt } from '@/lib/channels'
defineProps<{
  messageId?: string
  channel?: string
  attempts?: DeliveryAttempt[]
}>()
function state(attempt: DeliveryAttempt) {
  if (attempt.status === 'sent') return 'Submitted'
  if (attempt.status === 'read' && attempt.channel === 'sms') return 'Delivered'
  return (
    (
      {
        submitted: 'Submitted',
        delivered: 'Delivered',
        read: 'Read',
        failed: 'Failed',
        unknown: 'Unknown',
        queued: 'Queued',
        waiting: 'Waiting',
        sending: 'Submitting',
        cancelled: 'Cancelled',
      } as Record<string, string>
    )[attempt.status] || 'Outcome unavailable'
  )
}
</script>
<template>
  <div
    v-if="channel === 'sms' || attempts?.length"
    class="mb-2 space-y-1 text-xs"
  >
    <p class="font-medium">{{ channel === 'sms' ? 'SMS' : 'WhatsApp' }}</p>
    <details
      v-if="attempts?.length"
      class="rounded-md border border-current/20 p-2"
    >
      <summary
        class="cursor-pointer py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Delivery attempts ({{ attempts.length }})
      </summary>
      <p v-if="messageId" class="mt-2 break-all">
        Message reference: {{ messageId }}
      </p>
      <ol class="mt-2 space-y-3">
        <li
          v-for="attempt in attempts"
          :key="attempt.id"
          class="space-y-1 break-words"
        >
          <p class="font-medium">
            {{ attempt.channel === 'sms' ? 'SMS' : 'WhatsApp'
            }}{{ attempt.is_fallback ? ' fallback' : '' }} ·
            {{ state(attempt) }}
          </p>
          <p class="break-all">Attempt reference: {{ attempt.id }}</p>
          <p v-if="attempt.connection_id">
            Connection reference:
            <span class="break-all">{{ attempt.connection_id }}</span>
          </p>
          <p
            v-if="attempt.is_fallback && attempt.text"
            class="whitespace-pre-wrap"
          >
            {{ attempt.text }}
          </p>
          <p v-if="attempt.error_code">Reason: {{ attempt.error_code }}</p>
          <p v-if="attempt.status === 'unknown'">
            The delivery outcome has not been confirmed. Wait for the delivery
            report before taking further action. Review the original attempt and
            available delivery reports; do not create a replacement send to
            check its outcome.
          </p>
          <p
            v-if="
              attempt.channel === 'sms' &&
              ['delivered', 'read'].includes(attempt.status)
            "
          >
            Delivery confirmed. SMS has no read receipt.
          </p>
        </li>
      </ol>
      <p
        v-if="attempts.some((attempt) => attempt.channel === 'sms')"
        class="mt-3"
      >
        Stopping pending SMS dispatch cannot recall a message already accepted
        by the carrier.
      </p>
    </details>
  </div>
</template>
