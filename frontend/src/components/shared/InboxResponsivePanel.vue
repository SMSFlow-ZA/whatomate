<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { watch } from 'vue'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'

withDefaults(
  defineProps<{
    title: string
    description?: string
    align?: 'start' | 'center' | 'end'
  }>(),
  { align: 'start' },
)
const open = defineModel<boolean>('open', { default: false })
const mobile = useMediaQuery('(max-width: 639px)')
// A breakpoint change must not leave two traps or a detached popover open.
watch(mobile, () => {
  open.value = false
})
</script>

<template>
  <Dialog v-if="mobile" v-model:open="open">
    <DialogTrigger v-if="$slots.trigger" as-child
      ><slot name="trigger"
    /></DialogTrigger>
    <DialogContent class="inbox-ui inbox-mobile-sheet">
      <DialogHeader class="shrink-0 pr-12 text-left">
        <DialogTitle>{{ title }}</DialogTitle>
        <DialogDescription v-if="description">{{
          description
        }}</DialogDescription>
        <DialogDescription v-else class="sr-only">{{
          title
        }}</DialogDescription>
      </DialogHeader>
      <div class="inbox-responsive-body"><slot /></div>
    </DialogContent>
  </Dialog>
  <Popover v-else v-model:open="open">
    <PopoverTrigger v-if="$slots.trigger" as-child
      ><slot name="trigger"
    /></PopoverTrigger>
    <PopoverContent
      :align="align"
      :collision-padding="12"
      class="inbox-ui inbox-responsive-popover"
      :aria-label="title"
    >
      <slot />
    </PopoverContent>
  </Popover>
</template>
