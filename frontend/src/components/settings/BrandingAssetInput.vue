<script setup lang="ts">
import { computed, ref } from 'vue'
import { Label } from '@/components/ui/label'
const props = defineProps<{
  kind: 'logo' | 'favicon'
  disabled: boolean
  remove: boolean
  file?: File
  error?: string
  checking: boolean
}>()
const emit = defineEmits<{
  select: [file: File | undefined]
  default: [value: boolean]
}>()
const input = ref<HTMLInputElement>()
const label = computed(() =>
  props.kind === 'logo' ? 'Logo' : 'Browser icon (favicon)',
)
function clear() {
  if (input.value) input.value.value = ''
}
defineExpose({ clear })
</script>
<template>
  <div class="space-y-2">
    <Label :for="`brand-${kind}`">{{ label }}</Label>
    <input
      :id="`brand-${kind}`"
      ref="input"
      type="file"
      accept="image/png,image/jpeg"
      :disabled="disabled"
      :aria-invalid="!!error"
      :aria-describedby="`brand-${kind}-help${error ? ` brand-${kind}-error` : ''}`"
      class="brand-file block min-w-0 max-w-full text-sm text-foreground"
      @change="emit('select', ($event.target as HTMLInputElement).files?.[0])"
    />
    <p :id="`brand-${kind}-help`" class="text-sm text-muted-foreground">
      PNG/JPEG, up to {{ kind === 'logo' ? '2 MiB' : '512 KiB' }} and 2048 ×
      2048 pixels.
      {{
        kind === 'logo'
          ? 'Transparent PNG works best.'
          : 'A square icon works best.'
      }}
    </p>
    <p v-if="file" class="break-all text-sm text-foreground">
      Selected: {{ file.name }}
    </p>
    <p v-if="checking" class="text-sm text-muted-foreground" role="status">
      Checking {{ kind === 'logo' ? 'logo' : 'browser icon' }}…
    </p>
    <p
      v-if="error"
      :id="`brand-${kind}-error`"
      class="brand-field-error text-sm"
    >
      {{ error }}
    </p>
    <label class="flex min-h-[44px] items-center gap-3 text-sm text-foreground"
      ><input
        type="checkbox"
        :checked="remove"
        :disabled="disabled"
        class="size-4 shrink-0 accent-[var(--brand-accent)]"
        @change="emit('default', ($event.target as HTMLInputElement).checked)"
      />Use the default {{ kind }}</label
    >
  </div>
</template>
<style scoped>
.brand-file::file-selector-button {
  min-height: 44px;
  margin-inline-end: 0.75rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid hsl(var(--border));
  border-radius: 0.5rem;
  color: hsl(var(--foreground));
  background: hsl(var(--background));
  cursor: pointer;
  font: inherit;
}
</style>
