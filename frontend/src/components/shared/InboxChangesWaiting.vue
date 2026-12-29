<script setup lang="ts">
import { Clock3 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
</script>

<template>
  <aside
    class="inbox-warning inbox-changes-waiting flex items-start gap-2.5"
    role="status"
    aria-atomic="true"
  >
    <Clock3 class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0">
      <p class="font-medium">{{ t('inboxLive.pending') }}</p>
      <p>{{ t('inboxLive.protectedEdit') }}</p>
    </div>
  </aside>
</template>
