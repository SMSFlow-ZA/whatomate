<script setup lang="ts">
import { onMounted, onUnmounted, nextTick, ref, computed, watch } from 'vue'
import api from '@/services/api'
import { type ChannelConnection } from '@/lib/channels'
import { useAuthStore } from '@/stores/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/shared'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Info, Radio, AlertTriangle } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
const auth = useAuthStore(),
  connections = ref<ChannelConnection[]>([]),
  busy = ref(false),
  error = ref('')
const name = ref('SMSFlow'),
  clientID = ref(''),
  clientSecret = ref(''),
  maxSegments = ref(3),
  editing = ref<ChannelConnection | null>(null)
const balanceThreshold = ref('100')
const encrypted = ref(false),
  botFlowID = ref(''),
  botConsent = ref(false),
  flows = ref<
    { id: string; name: string; channel: string; enabled: boolean }[]
  >([])
const canWrite = computed(() =>
  auth.hasPermission('settings.channels', 'write'),
)
const dispatchState = ref<'loading' | 'paused' | 'ready' | 'unavailable'>(
  'loading',
)
const settingsLoaded = ref(false)
let generation = 0
onUnmounted(() => {
  generation++
})
const formHeading = ref<HTMLElement>()
const partialCredentials = computed(
  () => Boolean(clientID.value.trim()) !== Boolean(clientSecret.value),
)
const formValid = computed(
  () =>
    !!name.value.trim() &&
    maxSegments.value >= 1 &&
    maxSegments.value <= 10 &&
    Number.isInteger(maxSegments.value) &&
    !partialCredentials.value &&
    (!!editing.value || (!!clientID.value.trim() && !!clientSecret.value)) &&
    (!editing.value ||
      /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(balanceThreshold.value)),
)
const saveBlocked = computed(
  () =>
    busy.value ||
    !settingsLoaded.value ||
    !encrypted.value ||
    !formValid.value ||
    (!!editing.value && !currentEditing.value),
)
const saveHelp = computed(() =>
  partialCredentials.value
    ? 'Enter both a Client ID and Client secret to replace credentials, or clear both to keep the existing credentials.'
    : !editing.value && (!clientID.value.trim() || !clientSecret.value)
      ? 'Enter a connection name, Client ID and Client secret before saving.'
      : !formValid.value
        ? 'Check the name, segment limit and alert threshold.'
        : '',
)
function balanceUnit(c: ChannelConnection) {
  return c.balance?.unit === 'currency'
    ? c.balance.currency || 'currency (not specified)'
    : c.balance?.unit || 'units (not specified)'
}

// Use the latest server capabilities, rather than the object captured by Edit.
const currentEditing = computed(() =>
  settingsLoaded.value
    ? connections.value.find((c) => c.id === editing.value?.id)
    : undefined,
)
const repliesAvailable = computed(
  () => currentEditing.value?.capabilities.inbound === true,
)
async function reload() {
  const request = ++generation
  error.value = ''
  dispatchState.value = 'loading'
  settingsLoaded.value = false
  encrypted.value = false
  try {
    const [r, p, health] = await Promise.allSettled([
      api.get('/channel-connections'),
      api.get('/channels/providers'),
      api.get('/channels/health'),
    ])
    if (request !== generation) return
    const stopped =
      health.status === 'fulfilled'
        ? (health.value.data?.data || health.value.data)?.dispatch_stopped
        : undefined
    dispatchState.value =
      typeof stopped === 'boolean'
        ? stopped
          ? 'paused'
          : 'ready'
        : 'unavailable'
    if (r.status !== 'fulfilled' || p.status !== 'fulfilled')
      throw new Error('settings')
    connections.value = (r.value.data.data || r.value.data).connections || []
    encrypted.value =
      (p.value.data.data || p.value.data).credentials_configured === true
    settingsLoaded.value = true
    try {
      const f = await api.get('/chatbot/flows?limit=200')
      if (request !== generation) return
      flows.value = ((f.data.data || f.data).flows || []).filter(
        (f: any) => f.channel === 'sms' && f.enabled,
      )
    } catch {
      if (request === generation) flows.value = []
    }
  } catch {
    if (request !== generation) return
    connections.value = []
    flows.value = []
    dispatchState.value = 'unavailable'
    error.value =
      'Channel settings could not be loaded. Refresh before changing this connection.'
  }
}
async function edit(c: ChannelConnection) {
  if (busy.value) return
  editing.value = c
  balanceThreshold.value = c.balance_threshold || '100'
  botFlowID.value = c.bot_flow_id || ''
  botConsent.value = c.bot_consent_confirmed || false
  name.value = c.name
  maxSegments.value = c.max_segments
  clientID.value = ''
  clientSecret.value = ''
  error.value = ''
  await nextTick()
  formHeading.value?.focus()
  formHeading.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
}
function reset() {
  editing.value = null
  balanceThreshold.value = '100'
  botFlowID.value = ''
  botConsent.value = false
  name.value = 'SMSFlow'
  maxSegments.value = 3
  clientID.value = ''
  clientSecret.value = ''
}
async function save() {
  if (!canWrite.value || saveBlocked.value) return
  busy.value = true
  error.value = ''
  try {
    const credentials =
      clientID.value || clientSecret.value
        ? {
            client_id: clientID.value.trim(),
            client_secret: clientSecret.value,
          }
        : undefined
    if (!editing.value && !credentials) throw new Error('credentials')
    const body = {
      name: name.value.trim(),
      provider: 'smsflow',
      max_segments: maxSegments.value,
      credentials,
    }
    if (currentEditing.value)
      await api.put(`/channel-connections/${currentEditing.value.id}`, {
        ...body,
        enabled: currentEditing.value.enabled,
        balance_threshold: balanceThreshold.value,
        revalidate: currentEditing.value.error_code === 'validation_required',
        bot_flow_id: repliesAvailable.value ? botFlowID.value : '',
        bot_consent_confirmed: repliesAvailable.value
          ? botConsent.value
          : false,
      })
    else await api.post('/channel-connections', body)
    reset()
    await reload()
    toast.success('SMSFlow connection saved.')
  } catch {
    await reload()
    error.value =
      'Connection could not be saved. Check the credentials, SMPP integration access and connection settings. Check the refreshed connection list before retrying; the save result may be uncertain.'
  } finally {
    clientID.value = ''
    clientSecret.value = ''
    busy.value = false
  }
}
async function toggle(c: ChannelConnection) {
  if (
    busy.value ||
    !canWrite.value ||
    !settingsLoaded.value ||
    (!c.enabled && dispatchState.value !== 'ready')
  )
    return
  busy.value = true
  error.value = ''
  try {
    await api.put(`/channel-connections/${c.id}`, {
      name: c.name,
      max_segments: c.max_segments,
      enabled: !c.enabled,
    })
    await reload()
  } catch {
    error.value =
      'The connection changed or could not be updated. Reload and try again.'
  } finally {
    busy.value = false
  }
}
watch(
  () => auth.organizationId,
  () => {
    generation++
    reset()
    connections.value = []
    reload()
  },
)
onMounted(reload)
</script>
<template>
  <main
    class="channel-settings flex h-full min-h-0 min-w-0 flex-col bg-muted/30"
  >
    <PageHeader
      title="Channels"
      :icon="Radio"
      icon-gradient="bg-primary [&_svg]:text-primary-foreground shadow-none"
    />
    <div class="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
      <div class="mx-auto max-w-4xl space-y-6 pb-16">
        <p class="text-sm text-muted-foreground">
          Connect your SMSFlow account for SMS conversations and optional
          WhatsApp fallback.
        </p>
        <Alert variant="info" role="note"
          ><Info aria-hidden="true" class="h-4 w-4" /><AlertDescription
            >SMS usage is charged to your SMSFlow account. Connecting an account
            sends no SMS. Fallback stays off until you enable it in a sending
            workflow.</AlertDescription
          ></Alert
        >
        <p class="text-sm leading-relaxed text-muted-foreground">
          Use a dedicated SMSFlow API key with SMPP integration access. Messages
          use the existing SMPP integration service. Uncertain submissions wait
          for delivery reports and are never automatically sent again.
        </p>
        <Alert
          :variant="dispatchState === 'ready' ? 'info' : 'warning'"
          role="status"
          aria-live="polite"
        >
          <AlertTriangle
            v-if="dispatchState !== 'ready'"
            aria-hidden="true"
            class="h-4 w-4"
          /><Info v-else aria-hidden="true" class="h-4 w-4" />
          <AlertTitle>{{
            dispatchState === 'paused'
              ? 'SMS sending is paused by the host'
              : dispatchState === 'loading'
                ? 'Checking SMS sending status…'
                : dispatchState === 'unavailable'
                  ? 'Sending status is unavailable'
                  : 'Host dispatch is available'
          }}</AlertTitle>
          <AlertDescription class="space-y-3">
            <p v-if="dispatchState === 'paused'">
              You can configure or stop connections, but direct SMS and fallback
              cannot send messages while this restriction is active.
            </p>
            <p v-else-if="dispatchState === 'unavailable'">
              Enablement is blocked until status can be refreshed. You can still
              edit loaded settings or stop an enabled connection.
            </p>
            <p v-else-if="dispatchState === 'ready'">
              Each connection and sending workflow must also be enabled, with
              recipient consent.
            </p>
            <Button
              type="button"
              variant="outline"
              :disabled="busy || dispatchState === 'loading'"
              @click="reload"
              >Refresh status</Button
            >
          </AlertDescription>
        </Alert>
        <p
          v-if="settingsLoaded && !encrypted"
          role="alert"
          class="text-sm text-destructive"
        >
          Connection creation requires host-managed credential encryption. Ask
          your administrator for help.
        </p>
        <p
          v-if="error"
          role="alert"
          class="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          {{ error }}
        </p>
        <section
          v-for="c in connections"
          :key="c.id"
          :aria-label="c.name"
          class="space-y-3 rounded-xl border bg-card p-4 md:p-5"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="min-w-0 max-w-full break-words text-base font-semibold">
              {{ c.name }}
            </h2>
            <span class="rounded-md bg-muted px-2 py-1 text-xs font-medium">{{
              c.enabled ? 'Connection enabled' : 'Dispatch disabled'
            }}</span>
          </div>
          <p class="text-sm leading-relaxed text-muted-foreground">
            {{ c.provider }} · {{ c.max_segments }} segments maximum ·
            {{
              c.capabilities.inbound
                ? 'Reply-capable route'
                : 'One-way SMS · No inbound route'
            }}
          </p>
          <p
            v-if="c.balance?.amount != null"
            class="text-sm tabular-nums"
            :class="c.low_balance ? 'text-destructive' : ''"
          >
            Balance: {{ c.balance.amount }} {{ balanceUnit(c)
            }}<span v-if="c.low_balance"> · Low balance</span>
          </p>
          <p
            v-if="c.error_code || c.balance_error_code || c.poll_failures"
            class="text-sm text-destructive"
          >
            {{
              c.error_code === 'validation_required'
                ? 'Validate this connection before enabling dispatch.'
                : 'The provider connection needs attention. Check credentials, balance and reporting access.'
            }}
            Already-submitted messages are retained for reconciliation.
          </p>
          <div
            v-if="canWrite"
            class="flex flex-col gap-2 sm:flex-row sm:flex-wrap"
          >
            <Button variant="outline" :disabled="busy" @click="edit(c)"
              >Edit / rotate credentials</Button
            ><Button
              variant="outline"
              :disabled="busy || (!c.enabled && dispatchState !== 'ready')"
              @click="toggle(c)"
              >{{
                c.enabled ? 'Stop pending SMS dispatch' : 'Enable dispatch'
              }}</Button
            >
          </div>
        </section>
        <form
          v-if="canWrite"
          :aria-busy="busy"
          class="space-y-5 rounded-xl border bg-card p-4 md:p-5"
          @submit.prevent="save"
        >
          <h2
            ref="formHeading"
            tabindex="-1"
            class="text-base font-semibold outline-none"
          >
            {{ editing ? 'Edit connection' : 'Connect SMSFlow' }}
          </h2>
          <fieldset :disabled="busy" class="space-y-5">
            <label class="block text-sm font-medium"
              >Connection name<Input
                v-model="name"
                class="mt-2"
                maxlength="100"
                required
            /></label>
            <label class="block text-sm font-medium"
              >Client ID<Input
                v-model="clientID"
                class="mt-2"
                autocomplete="off"
                :aria-describedby="
                  editing ? 'channel-credentials-help' : undefined
                "
                :required="!editing"
            /></label>
            <label class="block text-sm font-medium"
              >Client secret<Input
                v-model="clientSecret"
                class="mt-2"
                type="password"
                autocomplete="new-password"
                :aria-describedby="
                  editing ? 'channel-credentials-help' : undefined
                "
                :required="!editing"
            /></label>
            <Alert
              v-if="editing"
              id="channel-credentials-help"
              variant="info"
              role="note"
              ><Info aria-hidden="true" class="h-4 w-4" /><AlertTitle
                >Existing credentials</AlertTitle
              ><AlertDescription
                >Leave both credential fields empty to keep the existing
                credentials. To rotate them, enter both replacements. Rotation
                must retain the same registered account and
                connection.</AlertDescription
              ></Alert
            >
            <p
              v-if="saveHelp"
              id="channel-save-help"
              class="text-sm"
              :class="
                partialCredentials
                  ? 'text-destructive'
                  : 'text-muted-foreground'
              "
              aria-live="polite"
            >
              {{ saveHelp }}
            </p>
            <label v-if="editing" class="block text-sm font-medium"
              >Low-balance alert threshold<Input
                v-model="balanceThreshold"
                inputmode="decimal"
                class="mt-2"
                required
              /><span
                class="mt-2 block text-sm font-normal text-muted-foreground"
                >Uses the account’s reported balance units, without conversion.
                A balance unit is not an SMS segment or a ZAR price.</span
              ></label
            >
            <div v-if="editing && repliesAvailable" class="space-y-3">
              <label class="block text-sm font-medium"
                >SMS reply bot<select
                  v-model="botFlowID"
                  class="mt-2 block w-full rounded-md border bg-background p-2"
                >
                  <option value="">No automatic replies</option>
                  <option v-for="f in flows" :key="f.id" :value="f.id">
                    {{ f.name }}
                  </option>
                </select></label
              ><label v-if="botFlowID" class="flex items-start gap-2 text-sm"
                ><input v-model="botConsent" type="checkbox" class="mt-1" />I
                confirm consent for automated SMS replies. STOP replies suppress
                further SMS.</label
              >
              <p class="text-sm text-muted-foreground">
                Create an SMS flow under Chatbot → Flows first. SMS bots support
                text, prompts, text choices, conditions, timing and variables.
              </p>
            </div>
            <p
              v-else-if="currentEditing"
              class="text-sm leading-relaxed text-muted-foreground"
            >
              One-way SMS supports outbound messages and delivery reports. This
              connection has no inbound route, so SMS reply bots are
              unavailable. Saving removes any stale reply-bot binding.
            </p>
            <label class="block text-sm font-medium"
              >Maximum segments per message<Input
                v-model.number="maxSegments"
                class="mt-2 max-w-28"
                type="number"
                min="1"
                max="10"
                required
              /><span
                class="mt-2 block text-sm font-normal text-muted-foreground"
                >Messages above this limit are rejected, never shortened.</span
              ></label
            >
          </fieldset>
          <div class="flex flex-col gap-2 sm:flex-row">
            <Button
              :disabled="saveBlocked"
              :aria-describedby="saveHelp ? 'channel-save-help' : undefined"
              type="submit"
              >{{
                busy
                  ? 'Validating…'
                  : editing
                    ? 'Save changes'
                    : 'Save connection'
              }}</Button
            ><Button
              v-if="editing"
              type="button"
              variant="outline"
              :disabled="busy"
              @click="reset"
              >Cancel</Button
            >
          </div>
        </form>
      </div>
    </div>
  </main>
</template>
<style scoped>
.channel-settings { --muted-foreground: 240 5% 65%; }
:global(.light .channel-settings) { --muted-foreground: 215 20% 35%; }
.channel-settings :deep(button),
.channel-settings :deep(input:not([type='checkbox'])),
.channel-settings select {
  min-height: 44px;
}
.channel-settings :deep(input),
.channel-settings select {
  font-size: 16px;
}
</style>
