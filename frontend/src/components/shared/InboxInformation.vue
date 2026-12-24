<script setup lang="ts">
import { Info } from 'lucide-vue-next'
defineProps<{ title?: string }>()
</script>

<template>
  <aside class="inbox-information flex items-start gap-2.5">
    <Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0">
      <p v-if="title" class="font-medium">{{ title }}</p>
      <slot />
    </div>
  </aside>
</template>
