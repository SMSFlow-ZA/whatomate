<script setup lang="ts">
import { ref, watch } from 'vue'
import { Clock as Clock3, ChevronDown } from '@/lib/icons'
import { useI18n } from 'vue-i18n'
import type { InboxSLA } from '@/services/inbox'
import InboxSLAIndicators from './InboxSLAIndicators.vue'
const props = defineProps<{
  sla: InboxSLA
  caseId: string
  waiting?: boolean
}>()
const { t } = useI18n()
const open = ref(false)
watch(
  () => props.caseId,
  () => {
    open.value = false
  },
)
</script>
<template>
  <section
    class="inbox-response-disclosure mt-2"
    :aria-label="t('inboxUX.responseTargets')"
  >
    <button
      type="button"
      class="ghost inbox-target-toggle"
      :aria-expanded="open"
      @click="open = !open"
    >
      <Clock3 class="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{{ t('inboxUX.responseTargets') }}</span>
      <ChevronDown
        class="ml-auto h-4 w-4 shrink-0"
        :class="{ 'rotate-180': open }"
        aria-hidden="true"
      />
    </button>
    <InboxSLAIndicators :sla="sla" summary-only />
    <div v-if="open" class="inbox-target-details">
      <InboxSLAIndicators :sla="sla" expanded />
      <p v-if="waiting" class="inbox-caption mt-3">
        {{ t('inboxPresentation.waitingClocks') }}
      </p>
    </div>
  </section>
</template>
