<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import InboxCaseBadge from './InboxCaseBadge.vue'
import type { CaseStatus, CasePriority } from '@/services/inbox'
defineProps<{
  status: CaseStatus
  priority: CasePriority
  disabled?: boolean
}>()
const emit = defineEmits<{
  status: [value: CaseStatus]
  priority: [value: CasePriority]
}>()
const { t } = useI18n()
const statuses: CaseStatus[] = [
  'open',
  'pending',
  'waiting_customer',
  'snoozed',
]
const priorities: CasePriority[] = ['low', 'normal', 'high', 'urgent']
let openingSnooze = false
function selectStatus(value: unknown) {
  openingSnooze = value === 'snoozed'
  emit('status', value as CaseStatus)
}
function restoreStatusFocus(event: Event) {
  // The snooze form takes focus; restoring the old select trigger would dismiss it.
  if (openingSnooze) event.preventDefault()
  openingSnooze = false
}
</script>
<template>
  <div class="inbox-control-fields">
    <div class="inbox-label">
      <span>{{ t('inboxRefinement.statusLabel') }}</span>
      <InboxCaseBadge v-if="status === 'resolved'" status="resolved" />
      <Select
        v-else
        :model-value="status"
        :disabled="disabled"
        @update:model-value="selectStatus"
      >
        <SelectTrigger
          :aria-label="t('inboxWorkflow.caseStatus')"
          class="inbox-status-trigger"
          ><SelectValue><InboxCaseBadge :status="status" /></SelectValue
        ></SelectTrigger>
        <SelectContent
          class="inbox-ui inbox-status-menu"
          @close-auto-focus="restoreStatusFocus"
        >
          <SelectItem
            v-for="state in statuses"
            :key="state"
            :value="state"
            :text-value="t('inboxWorkflow.status.' + state)"
          >
            <span class="block font-medium">{{
              t('inboxWorkflow.status.' + state)
            }}</span>
            <span class="inbox-caption mt-0.5 block whitespace-normal">{{
              t('inboxRefinement.statusHint.' + state)
            }}</span>
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div v-if="status !== 'resolved'" class="inbox-label">
      <span>{{ t('inboxRefinement.priorityLabel') }}</span>
      <Select
        :model-value="priority"
        :disabled="disabled"
        @update:model-value="emit('priority', $event as CasePriority)"
      >
        <SelectTrigger :aria-label="t('inboxWorkflow.casePriority')"
          ><SelectValue><InboxCaseBadge :priority="priority" /></SelectValue
        ></SelectTrigger>
        <SelectContent class="inbox-ui"
          ><SelectItem v-for="item in priorities" :key="item" :value="item">{{
            t('inboxWorkflow.priority.' + item)
          }}</SelectItem></SelectContent
        >
      </Select>
    </div>
  </div>
</template>
