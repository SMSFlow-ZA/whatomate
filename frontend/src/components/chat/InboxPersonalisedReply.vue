<script setup lang="ts">
import Modal from '@/components/oat/Modal.vue'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useInboxSheetViewport } from '@/composables/useInboxSheetViewport'
import { useI18n } from 'vue-i18n'
import { useInboxDialogFocus } from '@/composables/useInboxDialogFocus'
import { inboxService, type InboxWorkflowPreview } from '@/services/inbox'
import type { messagesService } from '@/services/api'
import InboxWorkflowPreviewPanel from './InboxWorkflowPreview.vue'

const props = defineProps<{
  account: string
  contact: string
  text: string
  sending: boolean
  sendError?: string
  viewer?: string
  cannedResponseId?: string
}>()
export type PersonalisedReply = {
  body: string
  interactive?: Parameters<typeof messagesService.send>[1]['interactive']
  client_message_id: string
  personalisation: NonNullable<
    Parameters<typeof messagesService.send>[1]['personalisation']
  >
}
const emit = defineEmits<{ confirm: [reply: PersonalisedReply] }>()
const { t } = useI18n()
const mobile = useMediaQuery('(max-width: 639px)')
const sheetStyle = useInboxSheetViewport()
const open = ref(false),
  busy = ref(false),
  error = ref('')
const confirming = ref(false)
const reviewedError = ref('')
const needsFreshReview = computed(
  () => !!props.sendError && reviewedError.value !== props.sendError,
)
watch(
  () => props.sendError,
  () => {
    generation++
    preview.value = undefined
    confirming.value = false
  },
)
const preview = ref<InboxWorkflowPreview>()
let generation = 0,
  operationId = ''
const context = computed(() =>
  [
    props.viewer,
    props.account,
    props.contact,
    props.text,
    props.cannedResponseId,
  ].join('\u0000'),
)
watch(context, () => {
  generation++
  open.value = false
  preview.value = undefined
  operationId = ''
})
watch(open, (value) => {
  if (value) void nextTick(focusTitle)
  if (!value) {
    generation++
    busy.value = false
  }
})
watch(
  () => props.sending,
  (value) => {
    if (!value) confirming.value = false
  },
)
onUnmounted(() => {
  generation++
})
async function review() {
  if (props.sending) return
  const current = ++generation,
    captured = context.value
  open.value = true
  busy.value = true
  preview.value = undefined
  confirming.value = false
  error.value = ''
  try {
    const thread = await inboxService.conversation(props.account, props.contact)
    if (current !== generation || captured !== context.value || !open.value)
      return
    const c = thread.data.data.case
    if (!c || c.status === 'resolved') {
      error.value = t('inboxPersonalisation.startCase')
      return
    }
    const { data } = props.cannedResponseId
      ? await inboxService.previewMessage(c.id, '', props.cannedResponseId)
      : await inboxService.previewMessage(c.id, props.text)
    if (current !== generation || captured !== context.value || !open.value)
      return
    if (data.data.reply?.canned_response_id !== props.cannedResponseId) {
      error.value = t('inboxPersonalisation.previewError')
      return
    }
    reviewedError.value = props.sendError ?? ''
    preview.value = data.data
    if (!operationId) operationId = crypto.randomUUID()
  } catch {
    if (current === generation)
      error.value = t('inboxPersonalisation.previewError')
  } finally {
    if (current === generation) busy.value = false
  }
}
function confirm() {
  const result = preview.value
  if (
    busy.value ||
    needsFreshReview.value ||
    props.sending ||
    confirming.value ||
    !result?.case_id ||
    result.case_version === undefined ||
    !result.confirmation ||
    !result.reply ||
    result.send_unavailable
  )
    return
  confirming.value = true
  emit('confirm', {
    body: result.reply.text,
    ...(result.reply.interactive
      ? { interactive: result.reply.interactive }
      : {}),
    client_message_id: operationId,
    personalisation: {
      case_id: result.case_id,
      version: result.case_version,
      authored_text: props.cannedResponseId ? '' : props.text,
      ...(props.cannedResponseId
        ? { canned_response_id: props.cannedResponseId }
        : {}),
      confirmation: result.confirmation,
    },
  })
}
function changeOpen(value: boolean) {
  if (!props.sending) open.value = value
}
function close() {
  open.value = false
  operationId = ''
}
const restoreFocus = useInboxDialogFocus(open, () =>
  document.getElementById(
    props.cannedResponseId
      ? 'canned-response-picker-button'
      : 'inbox-reply-composer',
  ),
)
function focusTitle() {
  void nextTick(() =>
    { const heading = document.querySelector<HTMLElement>('dialog[open] h3'); if(heading){heading.tabIndex=-1; heading.focus({preventScroll:true})} },
  )
}
defineExpose({ review, close })
</script>
<template>
  <Modal :open="open" @update:open="changeOpen" @close="restoreFocus" :prevent-close="sending" :style="mobile ? sheetStyle : undefined" :title="(t('inboxPersonalisation.review'))" :description="(t('inboxPersonalisation.reviewHelp'))" class="inbox-ui inbox-personalised-dialog" size="large">
    
      
        
        
      
      <p v-if="busy" role="status">{{ t('common.loading') }}</p>
      <p v-if="sendError" role="alert" class="inbox-notice">
        {{ sendError }} {{ t('inboxPersonalisation.uncertain') }}
      </p>
      <button
        v-if="sendError"
        type="button"
       
        :disabled="busy || sending"
        @click="review"
         class="outline">{{ t('inboxPersonalisation.refreshReview') }}</button>
      <template v-if="error"
        ><p role="alert" class="inbox-notice">{{ error }}</p>
        <button
          type="button"
         
          class="outline min-h-[44px]"
          :disabled="busy || sending"
          @click="review"
          >{{ t('common.retry') }}</button></template
      >
      <InboxWorkflowPreviewPanel
        v-if="preview"
        :preview="preview"
        purpose="reply"
      />
      <div class="inbox-personalised-actions flex flex-wrap justify-end gap-2">
        <button
          id="inbox-personalised-reply-cancel"
          class="outline min-h-[44px]"
          type="button"
         
          :disabled="sending"
          @click="changeOpen(false)"
          >{{ t('common.cancel') }}</button>
        <button
          type="button"
          class="min-h-[44px]"
          :disabled="
            busy ||
            needsFreshReview ||
            sending ||
            confirming ||
            !preview?.confirmation ||
            preview?.send_unavailable
          "
          @click="confirm"
          >{{ t('inboxPersonalisation.sendReviewed') }}</button>
      </div>
    
  </Modal>
</template>
