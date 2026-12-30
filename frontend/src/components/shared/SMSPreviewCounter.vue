<script setup lang="ts">
import type { SMSPreviewState } from '@/lib/channels'
defineProps<{ preview: SMSPreviewState }>()
</script>
<template>
  <div
    class="sms-preview-counter flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums"
    aria-live="polite"
    role="status"
  >
    <span
      >{{ preview.characters }}
      {{ preview.characters === 1 ? 'character' : 'characters' }}</span
    >
    <span v-if="preview.state === 'loading'">Checking SMS segments…</span>
    <span v-else-if="preview.state === 'error'" class="text-destructive">{{
      preview.error
    }}</span>
    <span v-else
      >{{ preview.segments }} of {{ preview.maximum }}
      {{ preview.maximum === 1 ? 'segment' : 'segments'
      }}<template v-if="preview.encoding">
        · {{ preview.encoding }}</template
      ></span
    >
  </div>
</template>
