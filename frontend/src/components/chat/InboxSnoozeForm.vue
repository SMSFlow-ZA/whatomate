<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Button } from '@/components/ui/button'
defineProps<{
  options: { key: string; until: string; timezone: string }[]
  disabled?: boolean
}>()
const deadline = defineModel<string>({ required: true })
const emit = defineEmits<{
  submit: []
  cancel: []
  suggestion: [until: string]
}>()
const { t } = useI18n()
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
</script>
<template>
  <form class="grid gap-4" @submit.prevent="emit('submit')">
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="option in options"
        :key="option.key"
        type="button"
        variant="outline"
        size="sm"
        :disabled="disabled"
        @click="emit('suggestion', option.until)"
        >{{ t('inboxReview.snooze.' + option.key) }}</Button
      >
    </div>
    <p class="inbox-caption">{{ t('inboxReview.snoozeHelp') }}</p>
    <label class="inbox-label"
      >{{ t('inboxWorkflow.snoozeUntil')
      }}<input
        v-model="deadline"
        type="datetime-local"
        required
        :disabled="disabled"
    /></label>
    <p class="inbox-caption">
      {{ t('inboxRefinement.snoozeTimezone', { timezone }) }}
    </p>
    <div class="inbox-panel-footer">
      <Button
        type="button"
        variant="outline"
        :disabled="disabled"
        @click="emit('cancel')"
        >{{ t('common.cancel') }}</Button
      ><Button type="submit" :disabled="disabled">{{
        t('inboxRefinement.snoozeCase')
      }}</Button>
    </div>
  </form>
</template>
