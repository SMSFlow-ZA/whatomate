<script setup lang="ts">
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

defineProps<{
  open: boolean
  description?: string
  confirmLabel?: string
  disableLeave?: boolean
}>()

const emit = defineEmits<{
  stay: []
  leave: []
}>()
</script>

<template>
  <AlertDialog :open="open">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{
          $t('common.unsavedChangesTitle', 'Unsaved Changes')
        }}</AlertDialogTitle>
        <AlertDialogDescription>
          {{
            description ||
            $t(
              'common.unsavedChangesDesc',
              'You have unsaved changes. Are you sure you want to leave? Your changes will be lost.',
            )
          }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel class="min-h-[44px]" @click="emit('stay')">{{
          $t('common.stay', 'Stay')
        }}</AlertDialogCancel>
        <AlertDialogAction
          class="min-h-[44px]"
          :disabled="disableLeave"
          @click="emit('leave')"
          >{{ confirmLabel || $t('common.leave', 'Leave') }}</AlertDialogAction
        >
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
