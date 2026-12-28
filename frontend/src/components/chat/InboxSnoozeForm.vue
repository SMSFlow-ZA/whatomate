<script setup lang="ts">
import { useI18n } from 'vue-i18n'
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
      <button
        v-for="option in options"
        :key="option.key"
        type="button"
       
       
        :disabled="disabled"
        @click="emit('suggestion', option.until)"
         class="outline small">{{ t('inboxReview.snooze.' + option.key) }}</button>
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
      <button
        type="button"
       
        :disabled="disabled"
        @click="emit('cancel')"
         class="outline">{{ t('common.cancel') }}</button><button type="submit" :disabled="disabled">{{
        t('inboxRefinement.snoozeCase')
      }}</button>
    </div>
  </form>
</template>
