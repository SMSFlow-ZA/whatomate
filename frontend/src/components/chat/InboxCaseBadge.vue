<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import {
  CircleDot as Circle,
  Clock as Clock3,
  MessageCircle,
  Moon,
  CheckCircle2,
  Flag,
} from '@/lib/icons'
import type { CaseStatus, CasePriority } from '@/services/inbox'
defineProps<{ status?: CaseStatus; priority?: CasePriority }>()
const { t } = useI18n()
const icons = {
  open: Circle,
  pending: Clock3,
  waiting_customer: MessageCircle,
  snoozed: Moon,
  resolved: CheckCircle2,
}
</script>
<template>
  <span
    v-if="status"
    class="inbox-badge inbox-status-badge"
    :data-status="status"
  >
    <component
      :is="icons[status]"
      class="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    />
    {{ t('inboxWorkflow.status.' + status) }}
  </span>
  <span
    v-else-if="priority"
    class="inbox-badge inbox-priority-badge"
    :data-priority="priority"
  >
    <Flag class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{{
      t('inboxWorkflow.priority.' + priority)
    }}
  </span>
</template>
