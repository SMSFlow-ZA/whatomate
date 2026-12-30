<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import api from '@/services/api'
import {
  type ChannelConnection,
  type ChannelOptions,
  type SMSPreviewState,
  initialChannelOptions,
} from '@/lib/channels'
import SMSPreviewCounter from './SMSPreviewCounter.vue'
import { Button } from '@/components/ui/button'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { AlertTriangle } from 'lucide-vue-next'
const model = defineModel<ChannelOptions>({ required: true })
const draft = reactive<ChannelOptions>({
  ...initialChannelOptions(),
  ...model.value,
})
const selectionKeys = [
  'channel',
  'connection_id',
  'fallback_enabled',
  'sms_text',
  'timeout_enabled',
  'timeout_minutes',
] as const
watch(
  () => model.value,
  (value) => {
    const changed = selectionKeys.some((key) => draft[key] !== value[key])
    Object.assign(draft, value, changed ? { consent_confirmed: false } : {})
  },
  { deep: true },
)
watch(
  draft,
  (value) => {
    model.value = { ...value }
  },
  { deep: true },
)
const props = withDefaults(
  defineProps<{
    text?: string
    rich?: boolean
    allowDirectSms?: boolean
    disabled?: boolean
    showSetupHint?: boolean
    externalCounter?: boolean
    fallbackScope?: string
    allowAlternativeVariables?: boolean
  }>(),
  {
    text: '',
    rich: false,
    allowDirectSms: false,
    disabled: false,
    showSetupHint: true,
    externalCounter: false,
    fallbackScope: 'Applies to this message only.',
    allowAlternativeVariables: false,
  },
)
const emit = defineEmits<{
  blocked: [value: boolean]
  preview: [value: SMSPreviewState]
}>()
const connections = ref<ChannelConnection[]>([]),
  loaded = ref(false),
  loading = ref(false)
const dispatchStopped = ref(true),
  statusUnavailable = ref(false)
const selected = computed(() =>
  connections.value.find((c) => c.id === draft.connection_id),
)
const active = computed(() => draft.channel === 'sms' || draft.fallback_enabled)
const smsText = computed(() =>
  draft.channel === 'sms'
    ? props.text
    : draft.sms_text.trim()
      ? draft.sms_text
      : props.rich
        ? ''
        : props.text,
)
const preview = ref<SMSPreviewState>({
  characters: 0,
  segments: 0,
  maximum: 3,
  encoding: '',
  state: 'empty',
})
const alternativeError = computed(() => {
  if (draft.channel !== 'whatsapp' || !draft.fallback_enabled) return ''
  if (props.rich && !draft.sms_text.trim())
    return 'Enter an SMS version of this message before enabling SMS fallback.'
  if (!props.allowAlternativeVariables && /\{\{[^}]*\}\}/.test(draft.sms_text))
    return 'Write the final SMS text here. Variables and personalisation in the WhatsApp composer do not change this SMS version.'
  return ''
})
const invalidTimeout = computed(
  () =>
    draft.timeout_enabled &&
    (!Number.isInteger(draft.timeout_minutes) ||
      draft.timeout_minutes < 1 ||
      draft.timeout_minutes > 1440),
)
watch(
  () => selectionKeys.map((key) => draft[key]),
  () => {
    draft.consent_confirmed = false
  },
  { flush: 'sync' },
)
const blocked = computed(
  () =>
    active.value &&
    (!loaded.value ||
      dispatchStopped.value ||
      statusUnavailable.value ||
      !selected.value ||
      selected.value.enabled === false ||
      !!alternativeError.value ||
      invalidTimeout.value ||
      !draft.consent_confirmed ||
      preview.value.state !== 'ready'),
)
watch(blocked, (value) => emit('blocked', value), { immediate: true })
watch(preview, (value) => emit('preview', value), {
  immediate: true,
  deep: true,
})
let previewGeneration = 0,
  statusGeneration = 0
const previewRetry = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => [
    smsText.value,
    active.value,
    draft.connection_id,
    selected.value?.max_segments,
    previewRetry.value,
  ],
  () => {
    const generation = ++previewGeneration
    clearTimeout(timer)
    const text = smsText.value,
      maximum = selected.value?.max_segments ?? 3
    preview.value = {
      characters: Array.from(text).length,
      segments: 0,
      maximum,
      encoding: '',
      state: !active.value || !text.trim() ? 'empty' : 'loading',
    }
    if (!active.value || !text.trim()) return
    timer = setTimeout(async () => {
      try {
        const r = await api.post('/channels/preview', {
          text,
          max_segments: maximum,
        })
        if (generation !== previewGeneration) return
        const p = r.data.data || r.data
        if (
          !Number.isInteger(p.segments) ||
          p.segments < 1 ||
          p.segments > maximum ||
          !['GSM-7', 'UTF-16'].includes(p.encoding)
        )
          throw Error('invalid preview')
        preview.value = {
          characters: Array.from(text).length,
          segments: p.segments,
          maximum,
          encoding: p.encoding,
          state: 'ready',
        }
      } catch (error: any) {
        if (generation !== previewGeneration) return
        preview.value = {
          characters: Array.from(text).length,
          segments: 0,
          maximum,
          encoding: '',
          state: 'error',
          error:
            error?.response?.status === 422
              ? `SMS exceeds the segment limit. The maximum is ${maximum} ${maximum === 1 ? 'segment' : 'segments'}. Shorten the SMS version before sending.`
              : 'Segment check unavailable. Retry before sending.',
        }
      }
    }, 300)
  },
  { immediate: true },
)
async function refresh() {
  const request = ++statusGeneration
  loading.value = true
  dispatchStopped.value = true
  try {
    const r = await api.get('/channels')
    if (request !== statusGeneration) return
    const data = r.data.data || r.data
    connections.value = data.connections || []
    statusUnavailable.value =
      typeof data.dispatch_stopped !== 'boolean' ||
      typeof data.outbound_held !== 'boolean'
    dispatchStopped.value =
      statusUnavailable.value || data.dispatch_stopped || data.outbound_held
  } catch {
    if (request === statusGeneration) {
      statusUnavailable.value = true
      connections.value = []
    }
  } finally {
    if (request === statusGeneration) {
      loaded.value = true
      loading.value = false
    }
  }
}
onMounted(refresh)
onUnmounted(() => {
  clearTimeout(timer)
  previewGeneration++
  statusGeneration++
})
</script>
<template>
  <fieldset
    v-if="connections.length || active"
    :disabled="disabled"
    class="channel-options mb-3 min-w-0 space-y-3 rounded-lg border p-3 text-sm"
  >
    <legend class="px-1 font-medium">Delivery channel</legend>
    <div
      class="grid min-w-0 gap-3 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)]"
    >
      <label class="block min-w-0 font-medium"
        >Send using
        <select
          v-model="draft.channel"
          class="mt-1 block w-full min-w-0 rounded-md border bg-background p-2 font-normal"
        >
          <option value="whatsapp">WhatsApp</option>
          <option v-if="!rich || allowDirectSms" value="sms">SMS</option>
        </select>
      </label>
      <div v-if="draft.channel === 'whatsapp'" class="min-w-0">
        <label class="flex min-h-[44px] items-center gap-2"
          ><input v-model="draft.fallback_enabled" type="checkbox" />Use SMS if
          WhatsApp cannot deliver</label
        >
        <p class="pl-6 text-sm text-muted-foreground">{{ fallbackScope }}</p>
      </div>
    </div>
    <template v-if="active">
      <label class="block min-w-0 font-medium"
        >SMS connection
        <select
          v-model="draft.connection_id"
          class="mt-1 block w-full min-w-0 max-w-full rounded-md border bg-background p-2 font-normal"
          required
        >
          <option disabled value="">Select a connection</option>
          <option
            v-if="draft.connection_id && !selected"
            :value="draft.connection_id"
            disabled
          >
            Selected connection is unavailable
          </option>
          <option
            v-for="c in connections"
            :key="c.id"
            :value="c.id"
            :disabled="c.enabled === false"
          >
            {{ c.name }}
          </option>
        </select>
      </label>
      <p v-if="selected" class="text-sm text-muted-foreground">
        {{
          selected.capabilities.inbound ? 'Reply-capable SMS' : 'One-way SMS'
        }}
        · Maximum {{ selected.max_segments }}
        {{ selected.max_segments === 1 ? 'segment' : 'segments' }} per
        message.{{
          !selected.capabilities.inbound
            ? ' No inbound route is configured.'
            : ''
        }}
      </p>
      <p v-else-if="loaded" class="text-sm text-muted-foreground">
        Choose an enabled connection. An administrator can configure connections
        in Settings → Channels.
      </p>
      <label
        v-if="draft.fallback_enabled && draft.channel === 'whatsapp'"
        class="block"
        >SMS version <span v-if="rich">(required)</span>
        <textarea
          v-model="draft.sms_text"
          :required="rich"
          class="mt-1 block w-full rounded-md border bg-background p-2"
          rows="2"
          :placeholder="
            rich
              ? 'Write a plain-text alternative'
              : 'Leave empty to reuse the plain-text message'
          "
        />
      </label>
      <p
        v-if="draft.fallback_enabled && draft.channel === 'whatsapp'"
        class="text-sm text-muted-foreground"
      >
        Plain text can reuse the WhatsApp message. Templates, media and buttons
        need an authored SMS version.<span v-if="!allowAlternativeVariables">
          Write final SMS text; the WhatsApp variable and personalisation
          controls do not edit this field.</span
        >
      </p>
      <p
        v-if="alternativeError"
        role="alert"
        class="text-sm text-red-300 light:text-red-700"
      >
        {{ alternativeError }}
      </p>
      <SMSPreviewCounter
        v-if="draft.channel === 'whatsapp' || !externalCounter"
        :preview="preview"
      />
      <template v-if="draft.channel === 'whatsapp' && draft.fallback_enabled">
        <label class="flex min-h-[44px] items-center gap-2"
          ><input v-model="draft.timeout_enabled" type="checkbox" />Also fall
          back if WhatsApp remains undelivered</label
        >
        <p class="text-sm text-muted-foreground">
          When enabled, the default timeout is 10 minutes. You can choose a
          different wait below.
        </p>
        <label v-if="draft.timeout_enabled" class="flex items-center gap-2"
          >Wait
          <input
            v-model.number="draft.timeout_minutes"
            type="number"
            min="1"
            max="1440"
            class="w-20 rounded-md border bg-background p-2"
          />
          {{ draft.timeout_minutes === 1 ? 'minute' : 'minutes' }}</label
        >
        <p
          v-if="invalidTimeout"
          role="alert"
          class="text-sm text-red-300 light:text-red-700"
        >
          Choose a whole number from 1 to 1440 minutes.
        </p>
        <Alert variant="warning"
          ><AlertTriangle aria-hidden="true" class="h-4 w-4" /><AlertTitle
            >Both messages may arrive</AlertTitle
          ><AlertDescription
            >If WhatsApp delivers after SMS is submitted, the recipient may
            receive both messages. Delivered but unread messages never trigger
            SMS fallback.</AlertDescription
          ></Alert
        >
      </template>
      <label class="flex min-h-[44px] items-start gap-2"
        ><input
          v-model="draft.consent_confirmed"
          type="checkbox"
          class="mt-1"
        />I confirm these recipients may receive this SMS. SMSFlow charges apply
        to my connected account.</label
      >
      <Button
        v-if="preview.state === 'error'"
        type="button"
        variant="outline"
        @click="previewRetry++"
        >Retry segment check</Button
      >
      <Alert
        v-if="dispatchStopped || statusUnavailable"
        variant="warning"
        role="status"
        ><AlertTriangle aria-hidden="true" class="h-4 w-4" /><AlertTitle>{{
          statusUnavailable
            ? 'SMS sending status is unavailable'
            : loading
              ? 'Checking SMS sending status…'
              : 'SMS sending is paused by the host'
        }}</AlertTitle
        ><AlertDescription class="space-y-2"
          ><p>
            Direct SMS and fallback cannot dispatch until sending is available.
            Your text is kept. For WhatsApp without SMS fallback, clear “Use SMS
            if WhatsApp cannot deliver”. The separate WhatsApp sending rules
            still apply.
          </p>
          <Button
            type="button"
            variant="outline"
            :disabled="loading"
            @click="refresh"
            >Refresh status</Button
          ></AlertDescription
        ></Alert
      >
    </template>
  </fieldset>
  <p
    v-else-if="loaded && showSetupHint"
    class="mb-2 text-xs text-muted-foreground"
  >
    SMS is available after an administrator connects SMSFlow in Settings →
    Channels.
  </p>
</template>
<style scoped>
.channel-options select,
.channel-options input:not([type='checkbox']),
.channel-options :deep(button) {
  min-height: 44px;
}
.channel-options select,
.channel-options textarea,
.channel-options input:not([type='checkbox']) {
  font-size: 16px;
}
</style>
