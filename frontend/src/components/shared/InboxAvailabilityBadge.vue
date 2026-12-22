<script setup lang="ts">
import { useI18n } from 'vue-i18n'
defineProps<{ available: boolean }>()
const { t } = useI18n()
</script>
<template>
  <span
    class="inbox-badge inbox-availability-badge"
    :data-available="available"
  >
    {{ t(available ? 'inboxCapacity.available' : 'inboxCapacity.unavailable') }}
  </span>
</template>
