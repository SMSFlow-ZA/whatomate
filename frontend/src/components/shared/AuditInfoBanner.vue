<script setup lang="ts">
import { Info } from 'lucide-vue-next'
defineProps<{ announce?: boolean }>()
</script>

<template>
  <div
    class="inbox-information audit-information"
    :role="announce ? 'status' : 'note'"
    :aria-live="announce ? 'polite' : undefined"
  >
    <Info class="audit-information-icon" aria-hidden="true" />
    <div class="audit-information-copy"><slot /></div>
  </div>
</template>

<style scoped>
.audit-information {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
}
.audit-information-icon {
  width: 1.125rem;
  height: 1.125rem;
  flex: 0 0 auto;
  margin-top: 0.125rem;
}
.audit-information-copy {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
