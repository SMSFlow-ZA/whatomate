<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useId } from 'vue'
import InboxCaseBadge from './InboxCaseBadge.vue'
import type { CaseStatus,CasePriority } from '@/services/inbox'
defineProps<{status:CaseStatus;priority:CasePriority;disabled?:boolean}>()
const emit=defineEmits<{status:[value:CaseStatus];priority:[value:CasePriority]}>()
const {t}=useI18n();const hint=useId()
const statuses:CaseStatus[]=['open','pending','waiting_customer','snoozed']
const priorities:CasePriority[]=['low','normal','high','urgent']
</script>
<template><div class="inbox-control-fields"><label class="inbox-label"><span>{{t('inboxRefinement.statusLabel')}}</span><InboxCaseBadge v-if="status==='resolved'" status="resolved"/><select v-else :value="status" :disabled="disabled" :aria-label="t('inboxWorkflow.caseStatus')" :aria-describedby="hint" @change="emit('status',($event.target as HTMLSelectElement).value as CaseStatus)"><option v-for="item in statuses" :key="item" :value="item">{{t('inboxWorkflow.status.'+item)}}</option></select><span :id="hint" class="inbox-caption">{{t('inboxRefinement.statusHint.'+status)}}</span></label><label v-if="status!=='resolved'" class="inbox-label"><span>{{t('inboxRefinement.priorityLabel')}}</span><select :value="priority" :disabled="disabled" :aria-label="t('inboxWorkflow.casePriority')" @change="emit('priority',($event.target as HTMLSelectElement).value as CasePriority)"><option v-for="item in priorities" :key="item" :value="item">{{t('inboxWorkflow.priority.'+item)}}</option></select></label></div></template>
