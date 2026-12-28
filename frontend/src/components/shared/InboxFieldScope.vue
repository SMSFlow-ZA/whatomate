<script setup lang="ts">
import { useI18n } from 'vue-i18n'
defineProps<{ scope: 'case' | 'contact' }>()
const { t } = useI18n()
</script>
<template>
  <span class="inbox-badge inbox-field-scope" :data-scope="scope">{{
    t('inboxFields.scope.' + scope)
  }}</span>
</template>
