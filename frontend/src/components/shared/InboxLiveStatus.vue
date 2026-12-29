<script setup lang="ts">
import { computed } from 'vue'
import { Radio, RefreshCw, Clock3, ShieldAlert } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import type { InboxLiveState } from '@/services/inboxLive'
const props = defineProps<{
  state: InboxLiveState
  pending?: boolean
  compact?: boolean
}>()
const { t } = useI18n()
const label = computed(() => t('inboxLive.' + props.state))
const waiting = computed(() => props.pending && props.state !== 'denied')
const icon = computed(() =>
  props.state === 'live'
    ? Radio
    : props.state === 'denied'
      ? ShieldAlert
      : RefreshCw,
)
</script>
<template>
  <span
    class="inbox-live-status inbox-caption inline-flex max-w-full items-center gap-1.5"
    :title="label"
    :data-compact="compact && state === 'live' && !waiting"
    role="status"
    aria-live="polite"
    aria-atomic="true"
  >
    <component :is="icon" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span :class="{ 'sr-only': compact && state === 'live' && !waiting }">{{
      label
    }}</span>
    <span
      v-if="waiting"
      class="inbox-live-pending inline-flex items-center gap-1.5"
    >
      <Clock3 class="size-3.5 shrink-0" aria-hidden="true" />
      {{ t('inboxLive.pending') }}
    </span>
    <span class="sr-only">{{ t('inboxLive.help') }}</span>
  </span>
</template>
