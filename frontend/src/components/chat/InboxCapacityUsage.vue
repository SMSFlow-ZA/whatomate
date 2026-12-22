<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
const props = defineProps<{ active: number; maximum: number }>()
const { t } = useI18n()
const finite = computed(() => props.maximum > 0)
const filled = computed(() =>
  Math.min(100, Math.max(0, (props.active / props.maximum) * 100)),
)
</script>
<template>
  <div class="inbox-capacity-usage">
    <span class="inbox-caption">{{ t('inboxReview.capacityUsage') }}</span>
    <p class="inbox-capacity-value tabular-nums">
      {{ active }}
      <span>/ {{ finite ? maximum : t('inboxCapacity.unlimited') }}</span>
    </p>
    <div
      v-if="finite"
      class="inbox-capacity-meter"
      role="meter"
      :aria-label="t('inboxReview.capacityUsage')"
      :aria-valuemin="0"
      :aria-valuemax="maximum"
      :aria-valuenow="Math.min(active, maximum)"
      :aria-valuetext="
        t('inboxReview.capacityValue', { active, limit: maximum })
      "
      :data-full="active >= maximum"
    >
      <span :style="{ width: filled + '%' }" />
    </div>
  </div>
</template>
