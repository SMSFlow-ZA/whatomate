<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { ArrowRight, CircleDot as Circle } from '@/lib/icons'
import type { CaseActivity } from '@/services/inbox'
import InboxCaseBadge from './InboxCaseBadge.vue'
const props = defineProps<{
  activity: CaseActivity[]
  currentCaseId: string
}>()
const { t, locale } = useI18n()
const route = useRoute()
const groups = computed(() => {
  const result = new Map<string, CaseActivity[]>()
  for (const entry of props.activity) {
    const entries = result.get(entry.case_id)
    if (entries) entries.push(entry)
    else result.set(entry.case_id, [entry])
  }
  return [...result.entries()]
})
const format = (value: string) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
</script>
<template>
  <div class="inbox-case-timeline">
    <section
      v-for="[caseId, entries] in groups"
      :id="'case-' + caseId"
      :key="caseId"
      class="inbox-timeline-group"
    >
      <h3 class="inbox-timeline-heading">
        <span>{{
          t(
            caseId === currentCaseId
              ? 'inboxRefinement.currentCase'
              : 'inboxRefinement.previousCase',
          )
        }}</span>
        <RouterLink
          :to="{ query: { ...route.query, case_id: caseId } }"
          class="underline underline-offset-2"
          >{{ t('inboxQuality.caseLabel') }}
          {{ caseId.slice(0, 8) }}</RouterLink
        >
      </h3>
      <ol class="inbox-timeline-entries">
        <li v-for="item in entries" :key="item.id" class="inbox-timeline-entry">
          <Circle class="inbox-timeline-marker h-3 w-3" aria-hidden="true" />
          <div class="min-w-0">
            <p class="font-medium">
              {{ t('inboxWorkflow.event.' + item.kind) }}
            </p>
            <p class="inbox-caption mt-0.5">
              {{
                item.actor_name ||
                t(
                  item.actor_id
                    ? 'inboxQuality.formerUser'
                    : 'inboxQuality.systemActor',
                )
              }}
            </p>
            <time :datetime="item.created_at" class="inbox-caption block">{{
              format(item.created_at)
            }}</time>
            <div
              v-if="item.to_status && item.to_status !== item.from_status"
              class="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <InboxCaseBadge
                v-if="item.from_status"
                :status="item.from_status"
              /><ArrowRight
                v-if="item.from_status"
                class="h-3.5 w-3.5"
                :aria-label="t('inboxRefinement.changedTo')"
              /><InboxCaseBadge :status="item.to_status" />
            </div>
            <div
              v-if="item.to_priority && item.to_priority !== item.from_priority"
              class="mt-2 flex flex-wrap items-center gap-1.5"
            >
              <InboxCaseBadge
                v-if="item.from_priority"
                :priority="item.from_priority"
              /><ArrowRight
                v-if="item.from_priority"
                class="h-3.5 w-3.5"
                :aria-label="t('inboxRefinement.changedTo')"
              /><InboxCaseBadge :priority="item.to_priority" />
            </div>
            <p v-if="item.assignee_name || item.team_name" class="mt-2 text-sm">
              {{ t('inboxRefinement.assignedTo') }}
              <span v-if="item.team_name">{{ item.team_name }}</span
              ><span v-if="item.team_name && item.assignee_name"> / </span
              >{{ item.assignee_name }}
            </p>
            <p v-if="item.detail" class="mt-2 break-words text-sm">
              {{ item.detail }}
            </p>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>
