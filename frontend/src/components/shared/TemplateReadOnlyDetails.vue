<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
const props = defineProps<{ template: {
  name: string; whatsapp_account: string; language: string; category: string; status: string
  header_type: string; header_content: string; body_content: string; footer_content: string
  buttons?: Array<{ text?: string; type?: string }>
} }>()
const { t } = useI18n()
const details = computed(() => [
  [t('templates.name', 'Name'), props.template.name],
  [t('templates.account', 'Account'), props.template.whatsapp_account],
  [t('templates.language', 'Language'), props.template.language],
  [t('templates.category', 'Category'), props.template.category],
  [t('templates.status', 'Status'), props.template.status],
])
</script>

<template>
  <Card data-testid="template-read-only-details">
    <CardHeader><CardTitle>{{ t('templates.details', 'Details') }}</CardTitle></CardHeader>
    <CardContent class="space-y-6">
      <dl class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div v-for="[label, value] in details" :key="label" class="min-w-0">
          <dt class="text-sm text-muted-foreground">{{ label }}</dt>
          <dd class="mt-1 break-words text-sm">{{ value || '—' }}</dd>
        </div>
      </dl>
      <div v-if="template.header_type && template.header_type !== 'NONE'">
        <h3 class="text-sm font-medium">{{ t('templates.header', 'Header') }} · {{ template.header_type }}</h3>
        <p v-if="template.header_type === 'TEXT'" class="mt-2 whitespace-pre-wrap break-words text-sm">{{ template.header_content }}</p>
      </div>
      <div>
        <h3 class="text-sm font-medium">{{ t('templates.bodyContent', 'Body content') }}</h3>
        <p class="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm leading-relaxed">{{ template.body_content }}</p>
      </div>
      <div v-if="template.footer_content">
        <h3 class="text-sm font-medium">{{ t('templates.footerContent', 'Footer content') }}</h3>
        <p class="mt-2 whitespace-pre-wrap break-words text-sm">{{ template.footer_content }}</p>
      </div>
      <div v-if="template.buttons?.length">
        <h3 class="text-sm font-medium">{{ t('templates.buttons', 'Buttons') }}</h3>
        <ul class="mt-2 space-y-2 text-sm">
          <li v-for="(button, index) in template.buttons" :key="index" class="break-words rounded-lg border border-border p-3">
            {{ button.text }} <span class="text-muted-foreground">({{ button.type }})</span>
          </li>
        </ul>
      </div>
    </CardContent>
  </Card>
</template>
