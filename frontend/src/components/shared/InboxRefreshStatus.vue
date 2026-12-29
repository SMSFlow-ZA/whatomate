<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { RefreshCw } from 'lucide-vue-next'
import InboxLiveStatus from './InboxLiveStatus.vue'
import { Button } from '@/components/ui/button'
import type { InboxLiveState } from '@/services/inboxLive'
defineProps<{
  state: InboxLiveState
  pending?: boolean
  updated?: string
  failed?: boolean
  busy?: boolean
  disabled?: boolean
}>()
defineEmits<{ refresh: [] }>()
const { t } = useI18n()
</script>
<template>
  <div class="inbox-refresh-status">
    <div class="inbox-refresh-status-copy">
      <InboxLiveStatus :state="state" :pending="pending" />
      <p v-if="updated" class="inbox-caption inbox-refresh-time">
        {{
          t(
            failed ? 'inboxReview.lastAvailableAt' : 'inboxQuality.lastUpdated',
            { time: updated },
          )
        }}
      </p>
    </div>
    <Button
      type="button"
      variant="outline"
      size="sm"
      :disabled="busy || disabled"
      @click="$emit('refresh')"
    >
      <RefreshCw class="mr-2 size-4" aria-hidden="true" />
      {{ t('inboxQuality.refresh') }}
    </Button>
  </div>
</template>
