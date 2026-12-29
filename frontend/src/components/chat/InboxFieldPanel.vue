<script setup lang="ts">
import '@/assets/inbox.css'
import { computed, nextTick, ref, watch, onMounted, onUnmounted } from 'vue'
import InboxLiveStatus from '@/components/shared/InboxLiveStatus.vue'
import InboxChangesWaiting from '@/components/shared/InboxChangesWaiting.vue'
import { useInboxLive } from '@/composables/useInboxLive'
import { isInboxAccessFailure } from '@/lib/inboxAccess'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import {
  inboxService,
  type FieldValue,
  type FieldDefinition,
} from '@/services/inbox'
import InboxFieldInput from './InboxFieldInput.vue'
import { useInboxDraftGuard } from '@/composables/useInboxDraftGuard'
import UnsavedChangesDialog from '@/components/shared/UnsavedChangesDialog.vue'

const props = defineProps<{
  contact: string
  account?: string
  caseId?: string
  canWrite?: boolean
}>()
const { t } = useI18n()
const definitions = ref<FieldDefinition[]>([])
const values = ref<Record<string, FieldValue>>({})
const stored = ref<Record<string, FieldValue>>({})
const subjectId = ref('')
const busy = ref('')
const ready = ref(false)
const failed = ref(false)
const staged = ref(false),
  accessChanged = ref(false)
const errors = ref<Record<string, string>>({})
const dirty = computed(() =>
  Object.keys(values.value).some(
    (id) => (values.value[id] ?? null) !== (stored.value[id] ?? null),
  ),
)
const { discardOpen, confirmDiscard, cancelDiscard, requestDiscard } =
  useInboxDraftGuard(() => dirty.value)
let request = 0
const visible = computed(() =>
  definitions.value.filter(
    (d) =>
      !d.archived_at ||
      Object.prototype.hasOwnProperty.call(stored.value, d.id),
  ),
)

async function load(background = false) {
  const sequence = ++request
  const authored = JSON.stringify(values.value)
  if (!background) ready.value = false
  failed.value = false
  const { account, contact } = props
  if (account && !props.caseId) return
  try {
    if (
      !(await inboxService.settings()).data.data.enabled ||
      sequence !== request
    )
      return
    const [rules, reply] = await Promise.all([
      inboxService.fieldDefinitions(account ? 'case' : 'contact'),
      inboxService.fieldValues(
        contact,
        account,
        account ? props.caseId : undefined,
      ),
    ])
    if (sequence !== request) return
    if (
      background &&
      (dirty.value || busy.value || authored !== JSON.stringify(values.value))
    ) {
      const nextValues = Object.fromEntries(
        reply.data.data.values.map((entry) => [
          entry.definition_id,
          entry.value,
        ]),
      )
      staged.value =
        JSON.stringify(rules.data.data.definitions) !==
          JSON.stringify(definitions.value) ||
        JSON.stringify(nextValues) !== JSON.stringify(stored.value)
      return false
    }
    if (account && props.caseId !== reply.data.data.subject_id)
      throw new Error('Case context changed')
    definitions.value = rules.data.data.definitions
    subjectId.value = reply.data.data.subject_id
    stored.value = Object.fromEntries(
      reply.data.data.values.map((entry) => [entry.definition_id, entry.value]),
    )
    values.value = { ...stored.value }
    ready.value = true
    staged.value = accessChanged.value = false
  } catch (error) {
    if (sequence === request) {
      if (isInboxAccessFailure(error)) clearPrivateFields()
      else failed.value = true
    }
    return false
  }
}
watch(
  () => [props.contact, props.account, props.caseId],
  () => load(),
  {
    immediate: true,
  },
)
function update(id: string, value: FieldValue) {
  values.value[id] = value
  delete errors.value[id]
}
async function save(d: FieldDefinition) {
  const sequence = request
  const focused = document.activeElement
  let saved = false
  const value = values.value[d.id] ?? null
  busy.value = d.id
  try {
    await inboxService.setFieldValue(
      props.contact,
      props.account,
      d.id,
      subjectId.value,
      value,
    )
    if (sequence === request) {
      stored.value[d.id] = value
      saved = true
      toast.success(t('settings.saved'))
    }
  } catch (error) {
    if (sequence === request) {
      if (isInboxAccessFailure(error)) {
        clearPrivateFields()
        return
      }
      errors.value[d.id] = t('inboxFields.saveError')
      toast.error(errors.value[d.id])
    }
  } finally {
    busy.value = ''
  }
  if (saved && sequence === request) {
    await nextTick()
    if (
      document.activeElement === document.body ||
      document.activeElement === focused
    )
      document.getElementById('field-input-' + d.id)?.focus()
  }
}
async function cancelField(id: string) {
  const sequence = request
  values.value[id] = stored.value[id] ?? null
  delete errors.value[id]
  await nextTick()
  if (sequence === request)
    document.getElementById('field-input-' + id)?.focus()
}
function clearPrivateFields() {
  request++
  definitions.value = []
  values.value = {}
  stored.value = {}
  subjectId.value = ''
  errors.value = {}
  staged.value = false
  accessChanged.value = true
  ready.value = false
  failed.value = true
  busy.value = ''
  cancelDiscard()
}
const live = useInboxLive(
  () =>
    props.account
      ? props.caseId
        ? { kind: 'case', case_id: props.caseId }
        : null
      : { kind: 'contact', contact_id: props.contact },
  {
    context: () => JSON.stringify([props.contact, props.account, props.caseId]),
    blocked: () => !!busy.value || dirty.value || discardOpen.value,
    refresh: () => load(true),
    denied: clearPrivateFields,
    clear: clearPrivateFields,
  },
)
function retryLoad() {
  if (ready.value) live.requestRefresh()
  else void load()
}
let livePoll: ReturnType<typeof setInterval> | undefined
function pollVisible() {
  if (document.visibilityState !== 'visible' || busy.value) return
  // Keep checking read authority even when a draft holds ordinary live hints.
  // load(true) stages changed values instead of replacing the authored draft.
  if (dirty.value || discardOpen.value) void load(true)
  else live.requestRefresh()
}
watch(dirty, (value) => {
  if (!value && staged.value) live.requestRefresh()
})
onMounted(() => {
  livePoll = setInterval(pollVisible, 30000)
  document.addEventListener('visibilitychange', pollVisible)
})
onUnmounted(() => {
  request++
  clearInterval(livePoll)
  document.removeEventListener('visibilitychange', pollVisible)
})
defineExpose({ requestLeave: requestDiscard, hasDraft: () => dirty.value })
</script>
<template>
  <UnsavedChangesDialog
    :open="discardOpen"
    @leave="confirmDiscard"
    @stay="cancelDiscard"
  />
  <section
    v-if="failed || (ready && visible.length)"
    class="inbox-ui inbox-fields-panel"
  >
    <div class="inbox-field-heading">
      <h3 class="inbox-section-heading">
        {{
          t(account ? 'inboxUX.caseFieldTitle' : 'inboxUX.contactFieldTitle')
        }}
      </h3>
      <InboxLiveStatus
        :state="accessChanged ? 'denied' : live.state.value"
        :pending="(live.pending.value || staged) && !(dirty && ready)"
        compact
      />
    </div>
    <InboxChangesWaiting
      v-if="(live.pending.value || staged) && dirty && ready"
      class="my-3"
    />
    <div v-if="failed" role="alert">
      {{
        t(
          accessChanged
            ? 'inboxLive.fieldAccessChanged'
            : ready
              ? 'inboxLive.fieldRefreshError'
              : 'inboxFields.loadError',
        )
      }}
      <p v-if="ready && dirty" class="inbox-caption">
        {{ t('inboxLive.finishFieldEdit') }}
      </p>
      <Button size="sm" variant="outline" @click="retryLoad">{{
        t('common.retry')
      }}</Button>
    </div>
    <ul v-if="ready" class="grid gap-2">
      <li v-for="d in visible" :key="d.id" class="grid gap-1">
        <label class="inbox-field-label" :for="'field-input-' + d.id"
          >{{ d.label }}
          <small v-if="!canWrite && !d.archived_at">
            · {{ t('inboxReview.readOnly') }}</small
          >
          <small v-if="d.required_on_resolve && !d.archived_at">
            · {{ t('inboxFields.required') }}</small
          ><small v-if="d.archived_at">
            · {{ t('inboxFields.archived') }}</small
          ></label
        >
        <p
          :id="'field-help-' + d.id"
          class="inbox-caption"
          :class="{
            'sr-only':
              !d.description && !(d.conditional_required && !d.archived_at),
          }"
        >
          {{ d.description }}
          <span v-if="d.conditional_required && !d.archived_at">{{
            t('inboxIntake.conditional')
          }}</span>
          <span
            v-if="d.required_on_resolve && !d.archived_at"
            class="sr-only"
            >{{ t('inboxFields.required') }}</span
          >
          <span v-if="d.archived_at" class="sr-only">{{
            t('inboxFields.archived')
          }}</span>
        </p>
        <form class="inbox-field-editor" @submit.prevent="save(d)">
          <InboxFieldInput
            :id="'field-input-' + d.id"
            :definition="d"
            :aria-describedby="
              'field-help-' +
              d.id +
              (errors[d.id] ? ' field-error-' + d.id : '')
            "
            :aria-invalid="!!errors[d.id]"
            :model-value="values[d.id] ?? null"
            :disabled="!!d.archived_at || !canWrite || !!busy"
            @update:model-value="(value) => update(d.id, value)"
          />
          <div
            v-if="
              canWrite &&
              !d.archived_at &&
              (stored[d.id] ?? null) !== (values[d.id] ?? null)
            "
            class="inbox-field-actions"
          >
            <Button
              size="sm"
              variant="outline"
              type="submit"
              :disabled="
                !!busy || (stored[d.id] ?? null) === (values[d.id] ?? null)
              "
              >{{ t('common.save') }}</Button
            >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              :disabled="!!busy"
              @click="cancelField(d.id)"
              >{{ t('common.cancel') }}</Button
            >
          </div>
        </form>
        <p
          v-if="errors[d.id]"
          :id="'field-error-' + d.id"
          role="alert"
          class="text-sm text-destructive"
        >
          {{ errors[d.id] }}
        </p>
      </li>
    </ul>
  </section>
</template>
