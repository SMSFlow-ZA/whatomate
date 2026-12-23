<script setup lang="ts">
import { Eye } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
defineProps<{ description: string }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex items-start gap-2 text-sm text-muted-foreground" role="note" data-testid="read-only-notice">
    <Eye class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0">
      <p class="font-medium text-foreground">{{ t('permissions.readOnly', 'Read-only access') }}</p>
      <p class="mt-1 leading-relaxed">{{ description }}</p>
    </div>
  </div>
</template>
