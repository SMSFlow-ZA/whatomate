<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import axios from 'axios'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Info, AlertTriangle, Brain, Loader2 } from 'lucide-vue-next'
import { api } from '@/services/api'

const base = '/chatbot/ai-connections'
const organizationDefault = '00000000-0000-0000-0000-000000000000'
interface Profile {
  id: string
  name: string
  endpoint_id: string
  model: string
  enabled: boolean
  ready: boolean
  revision: number
  tested_at?: string
}
interface Assignment {
  account_id: string
  connection_id: string
  include_history: boolean
  include_context: boolean
}
interface Endpoint {
  id: string
  label: string
  kind: 'foundry' | 'compatible'
  host: string
  local_only: boolean
}
interface Settings {
  enabled: boolean
  can_write: boolean
  connections: Profile[]
  assignments: Assignment[]
  endpoints: Endpoint[]
  accounts: { id: string; name: string }[]
}
const props = defineProps<{ aiEnabled: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const settings = ref<Settings>()
const loading = ref(true),
  loadFailed = ref(false),
  unavailable = ref(false)
const busy = ref(''),
  status = ref(''),
  failure = ref(''),
  uncertainSave = ref(false)
const draft = ref({
  id: '',
  name: '',
  endpoint_id: '',
  model: '',
  credential: '',
})
const account = ref(organizationDefault),
  selected = ref(organizationDefault)
const history = ref(false),
  context = ref(false),
  acknowledged = ref(false)
const formHeading = ref<HTMLElement>()
const editing = computed(() => draft.value.id !== '')
const endpoint = computed(() =>
  settings.value?.endpoints.find((x) => x.id === draft.value.endpoint_id),
)
const selectedProfile = computed(() =>
  settings.value?.connections.find((x) => x.id === selected.value),
)
const selectedEndpoint = computed(() =>
  settings.value?.endpoints.find(
    (x) => x.id === selectedProfile.value?.endpoint_id,
  ),
)
const assigned = (id: string) =>
  settings.value?.assignments.some((x) => x.connection_id === id) ?? false
const saved = computed(() =>
  settings.value?.assignments.find((x) => x.account_id === account.value),
)
const inherited = computed(() =>
  account.value !== organizationDefault &&
  selected.value === organizationDefault
    ? settings.value?.assignments.find(
        (x) => x.account_id === organizationDefault,
      )
    : undefined,
)
const inheritedProfile = computed(() =>
  settings.value?.connections.find(
    (x) => x.id === inherited.value?.connection_id,
  ),
)
const selectable = computed(
  () =>
    settings.value?.connections.filter(
      (x) => x.ready || x.id === selected.value,
    ) ?? [],
)
const profileValid = computed(() => {
  const original = settings.value?.connections.find(
    (x) => x.id === draft.value.id,
  )
  return (
    !!draft.value.name.trim() &&
    !!draft.value.model.trim() &&
    !!endpoint.value &&
    (editing.value
      ? original?.endpoint_id === draft.value.endpoint_id ||
        !!draft.value.credential.trim()
      : !!draft.value.credential.trim())
  )
})
const assignmentValid = computed(
  () =>
    !loading.value &&
    !loadFailed.value &&
    (selected.value === organizationDefault ||
      (!!selectedProfile.value?.ready &&
        selectedProfile.value.enabled &&
        acknowledged.value &&
        Number.isInteger(selectedProfile.value.revision))),
)
let generation = 0,
  alive = true
onUnmounted(() => {
  alive = false
  generation++
  draft.value.credential = ''
})

function loadAssignment() {
  selected.value = saved.value?.connection_id ?? organizationDefault
  history.value = saved.value?.include_history ?? false
  context.value = saved.value?.include_context ?? false
  acknowledged.value = false
}
watch(account, loadAssignment)
watch(
  [selected, history, context],
  () => {
    acknowledged.value = false
  },
  { flush: 'sync' },
)
function resetDisclosure() {
  history.value = false
  context.value = false
  acknowledged.value = false
}

async function reload(syncAssignment = false) {
  const request = ++generation
  loading.value = true
  acknowledged.value = false
  try {
    const response = await api.get<{ data: Settings }>(base)
    if (!alive || request !== generation) return false
    settings.value = response.data.data
    loadFailed.value = false
    unavailable.value = false
    uncertainSave.value = false
    if (syncAssignment) loadAssignment()
    return true
  } catch (error) {
    if (!alive || request !== generation) return false
    unavailable.value =
      axios.isAxiosError(error) &&
      [403, 404].includes(error.response?.status ?? 0)
    loadFailed.value = true
    return false
  } finally {
    if (alive && request === generation) loading.value = false
  }
}
onMounted(() => reload(true))
function clearDraft() {
  draft.value = { id: '', name: '', endpoint_id: '', model: '', credential: '' }
}
async function edit(profile: Profile) {
  if (busy.value || assigned(profile.id)) return
  if (
    (draft.value.name || draft.value.model || draft.value.credential) &&
    !window.confirm('Discard the unsaved connection details?')
  )
    return
  draft.value = {
    id: profile.id,
    name: profile.name,
    endpoint_id: profile.endpoint_id,
    model: profile.model,
    credential: '',
  }
  await nextTick()
  formHeading.value?.focus()
}
function cancelEdit() {
  if (!window.confirm('Discard the unsaved connection details?')) return
  clearDraft()
  formHeading.value?.focus()
}
function showError(error: unknown) {
  const data = axios.isAxiosError(error) ? error.response?.data : undefined
  const category =
    typeof data?.data?.category === 'string'
      ? data.data.category
      : data?.error_type
  const messages: Record<string, string> = {
    authentication_failed:
      'The provider rejected the credential. Check it before testing again.',
    access_denied:
      'The provider denied access. Check the approved endpoint and credential.',
    endpoint_not_allowed:
      'The endpoint could not be reached under its approved network policy.',
    ai_connection_changed:
      'The connection changed. Refresh, review the data disclosure and test it again before assigning it.',
    ai_connection_not_ready:
      'Enable and test this connection before assigning it.',
    ai_connection_assigned:
      'Switch or remove its assignments before editing or deleting this connection.',
    ai_data_approval_required:
      'Review and approve the data shared with this connection before saving.',
    timeout: 'The connection test timed out. No chatbot response was enabled.',
    rate_limited: 'The provider is rate limited. Wait before testing again.',
    ai_connection_busy: 'This connection is busy. Wait before testing again.',
    invalid_response: 'The provider did not return a compatible text response.',
    invalid_request:
      'Check the connection fields and model or deployment name.',
  }
  failure.value =
    messages[category] ??
    'The operation could not be confirmed. Refresh the connections and check the saved state before trying again.'
  const latency = data?.data?.latency_ms
  if (Number.isFinite(latency) && latency > 0 && latency <= 35_000)
    failure.value += ` (${latency} ms)`
}
async function perform(
  kind: string,
  action: () => Promise<string>,
  syncAssignment = false,
) {
  if (
    busy.value ||
    loading.value ||
    loadFailed.value ||
    !settings.value?.can_write
  )
    return
  busy.value = kind
  failure.value = ''
  status.value = ''
  acknowledged.value = false
  try {
    const message = await action()
    if (!alive) return
    status.value = message
    if (!(await reload(syncAssignment)))
      failure.value =
        'The operation completed, but the list could not refresh. Refresh connections to check the saved state; do not repeat the operation.'
    emit('changed')
  } catch (error) {
    if (alive) showError(error)
  } finally {
    if (alive) busy.value = ''
  }
}
async function saveProfile() {
  if (!profileValid.value || uncertainSave.value) return
  await perform('save', async () => {
    const { id, name, endpoint_id, model, credential } = draft.value
    try {
      const payload = {
        name: name.trim(),
        endpoint_id,
        model: model.trim(),
        ...(credential ? { credential } : {}),
      }
      if (id) await api.put(`${base}/${id}`, payload)
      else await api.post(base, payload)
      clearDraft()
      return 'Connection saved. Test it before assigning it. AI Responses and existing assignments are unchanged.'
    } catch (error) {
      if (
        !axios.isAxiosError(error) ||
        !error.response ||
        error.response.status >= 500
      )
        uncertainSave.value = true
      throw error
    } finally {
      draft.value.credential = ''
    }
  })
}
function testProfile(profile: Profile) {
  return perform(`test:${profile.id}`, async () => {
    try {
      const response = await api.post<{ data: { latency_ms: number } }>(
        `${base}/${profile.id}/test`,
        {},
        { timeout: 35_000 },
      )
      return `Connection test passed in ${response.data.data.latency_ms} ms. This configuration is ready for assignment; AI Responses are unchanged.`
    } catch (error) {
      await reload()
      throw error
    }
  })
}
function setEnabled(profile: Profile) {
  if (
    profile.enabled &&
    assigned(profile.id) &&
    !window.confirm(
      'Disable this assigned connection? Its assignments stay saved, but chatbot requests use their existing failure path until it is enabled and tested again. No replacement model is selected.',
    )
  )
    return
  return perform(`enable:${profile.id}`, async () => {
    if (profile.enabled) await api.post(`${base}/${profile.id}/disable`)
    else await api.put(`${base}/${profile.id}`, { enabled: true })
    return profile.enabled
      ? 'Connection disabled. Existing assignments are kept; no replacement provider is selected.'
      : 'Connection enabled. Test it before it can be used.'
  })
}
function remove(profile: Profile) {
  if (
    assigned(profile.id) ||
    !window.confirm(`Delete the AI connection “${profile.name}”?`)
  )
    return
  return perform(`delete:${profile.id}`, async () => {
    await api.delete(`${base}/${profile.id}`)
    if (draft.value.id === profile.id) clearDraft()
    return 'Connection deleted. Other connections and assignments are unchanged.'
  })
}
function saveAssignment() {
  if (!assignmentValid.value) return
  // Capture the acknowledgement and configuration before perform clears it.
  const payload = {
    account_id: account.value,
    connection_id: selected.value,
    include_history: selectedProfile.value ? history.value : false,
    include_context: selectedProfile.value ? context.value : false,
    data_sharing_acknowledged: acknowledged.value,
    ...(selectedProfile.value
      ? { connection_revision: selectedProfile.value.revision }
      : {}),
  }
  return perform(
    'assignment',
    async () => {
      await api.put(`${base}/assignment`, payload)
      return 'AI assignment saved. Enable and save AI Responses separately to use it.'
    },
    true,
  )
}
</script>

<template>
  <section
    v-if="loading && !settings"
    class="mt-4 rounded-lg border bg-card p-5 text-sm"
    role="status"
    aria-label="Loading AI connections"
  >
    <Loader2
      aria-hidden="true"
      class="mr-2 inline h-4 w-4 animate-spin"
    />Loading AI connections…
  </section>
  <Alert
    v-else-if="loadFailed && !settings"
    variant="warning"
    class="mt-4"
    role="alert"
  >
    <AlertTriangle aria-hidden="true" class="h-4 w-4" /><AlertTitle
      >AI connections could not load</AlertTitle
    >
    <AlertDescription
      ><p>
        {{
          unavailable
            ? 'Custom AI connections are unavailable for this account or release. Ask your administrator.'
            : 'Your settings have not changed. Retry to load the connection list.'
        }}
      </p>
      <Button
        type="button"
        variant="outline"
        class="mt-3"
        :disabled="loading"
        @click="reload(true)"
        >Retry loading connections</Button
      ></AlertDescription
    >
  </Alert>
  <section
    v-else-if="settings?.enabled"
    class="ai-connections mt-4 min-w-0 space-y-5 rounded-lg border bg-card p-5"
    aria-labelledby="custom-ai-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 max-w-prose">
        <h3 id="custom-ai-heading" class="text-lg font-semibold">
          Your AI connections
        </h3>
        <p class="mt-1 text-sm text-muted-foreground">
          Use an approved Microsoft Foundry deployment or a self-hosted model
          for chatbot replies and AI Response flow steps.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        :disabled="!!busy || loading"
        @click="reload()"
        >Refresh connections</Button
      >
    </div>
    <Alert v-if="!props.aiEnabled" variant="info"
      ><Info aria-hidden="true" class="h-4 w-4" /><AlertDescription
        >Enable and save AI Responses above to use these assignments in
        chatbots. Saving or testing a connection does not enable AI
        Responses.</AlertDescription
      ></Alert
    >
    <p v-if="status" role="status" class="text-sm">{{ status }}</p>
    <p
      v-if="failure"
      role="alert"
      class="text-sm text-red-300 light:text-red-700"
    >
      {{ failure }}
    </p>
    <p
      v-if="loadFailed"
      role="alert"
      class="text-sm text-red-300 light:text-red-700"
    >
      The connection list could not refresh. Check the saved state with Refresh
      connections before making another change.
    </p>
    <ul v-if="settings.connections.length" class="divide-y rounded-md border">
      <li
        v-for="profile in settings.connections"
        :key="profile.id"
        class="min-w-0 p-4"
      >
        <article
          :aria-label="profile.name"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <div class="min-w-0 flex-1">
            <h4 class="break-words text-sm font-medium">{{ profile.name }}</h4>
            <div class="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span class="break-all text-muted-foreground">{{
                profile.model
              }}</span>
              <Badge
                variant="outline"
                :class="
                  profile.ready && profile.enabled && !loading && !loadFailed
                    ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                    : ''
                "
                >{{
                  loadFailed
                    ? 'Status unavailable'
                    : loading
                      ? 'Refreshing…'
                      : !profile.enabled
                        ? 'Disabled'
                        : profile.ready
                          ? 'Ready'
                          : 'Needs a connection test'
                }}</Badge
              >
              <Badge v-if="assigned(profile.id)" variant="secondary"
                >Assigned</Badge
              >
            </div>
            <p
              v-if="!profile.ready && profile.enabled"
              class="mt-2 text-sm text-muted-foreground"
            >
              Test this exact configuration before assigning or using it.
              Changes to its endpoint, model, credential or enabled state
              invalidate its previous test.
            </p>
          </div>
          <div v-if="settings.can_write" class="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              :disabled="!!busy || loading || loadFailed || !profile.enabled"
              :aria-label="`Test connection ${profile.name}`"
              @click="testProfile(profile)"
              >{{
                busy === `test:${profile.id}` ? 'Testing…' : 'Test connection'
              }}</Button
            >
            <Button
              type="button"
              variant="outline"
              :disabled="
                !!busy || loading || loadFailed || assigned(profile.id)
              "
              :aria-label="`Edit connection ${profile.name}`"
              @click="edit(profile)"
              >Edit</Button
            >
            <Button
              type="button"
              variant="outline"
              :disabled="!!busy || loading || loadFailed"
              :aria-label="`${profile.enabled ? 'Disable' : 'Enable'} connection ${profile.name}`"
              @click="setEnabled(profile)"
              >{{ profile.enabled ? 'Disable' : 'Enable' }}</Button
            >
            <Button
              type="button"
              variant="ghost"
              :disabled="
                !!busy || loading || loadFailed || assigned(profile.id)
              "
              :aria-label="`Delete connection ${profile.name}`"
              @click="remove(profile)"
              >Delete</Button
            >
          </div>
        </article>
        <p
          v-if="assigned(profile.id)"
          class="mt-3 text-sm text-muted-foreground"
        >
          Assigned connections cannot be edited or deleted. Test a replacement
          and switch assignments first. Disabling keeps assignments and uses the
          chatbot's existing failure path; it does not select another model.
        </p>
      </li>
    </ul>
    <div v-else-if="!loadFailed" class="py-3 text-center">
      <Brain
        aria-hidden="true"
        class="mx-auto mb-2 h-6 w-6 text-muted-foreground"
      />
      <p class="text-sm font-medium">No AI connections</p>
      <p class="mt-1 text-sm text-muted-foreground">
        Add an approved connection below to get started.
      </p>
    </div>

    <form
      v-if="settings.can_write"
      class="min-w-0 space-y-4 border-t pt-5"
      aria-labelledby="ai-connection-form-heading"
      @submit.prevent="saveProfile"
    >
      <h4
        id="ai-connection-form-heading"
        ref="formHeading"
        tabindex="-1"
        class="font-semibold"
      >
        {{ editing ? 'Edit connection' : 'Add a connection' }}
      </h4>
      <p
        v-if="settings.endpoints.length === 0"
        class="text-sm text-muted-foreground"
      >
        Ask your workspace operator to approve an endpoint before adding a
        connection.
      </p>
      <div class="grid min-w-0 gap-4 sm:grid-cols-2">
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>Connection name</span
          ><Input
            v-model="draft.name"
            required
            maxlength="100"
            :disabled="!!busy || loading || loadFailed"
        /></label>
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>Approved endpoint</span
          ><select
            v-model="draft.endpoint_id"
            aria-label="Approved endpoint"
            class="block w-full min-w-0 rounded-md border bg-background px-3 font-normal"
            required
            :disabled="!!busy || loading || loadFailed"
          >
            <option value="" disabled>Choose an endpoint</option>
            <option
              v-for="item in settings.endpoints"
              :key="item.id"
              :value="item.id"
            >
              {{ item.label || item.host }} ·
              {{
                item.local_only
                  ? 'Local only'
                  : item.kind === 'foundry'
                    ? 'Microsoft Foundry'
                    : 'OpenAI-compatible'
              }}
            </option></select
          ><span class="block font-normal text-muted-foreground"
            >Only endpoints approved by operations are available.</span
          ></label
        >
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>{{
            endpoint?.kind === 'foundry' ? 'Deployment name' : 'Model name'
          }}</span
          ><Input
            v-model="draft.model"
            required
            maxlength="150"
            :disabled="!!busy || loading || loadFailed"
        /></label>
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>{{
            endpoint?.kind === 'foundry' ? 'API key' : 'Gateway token'
          }}</span
          ><Input
            v-model="draft.credential"
            type="password"
            autocomplete="new-password"
            :required="!editing"
            :disabled="!!busy || loading || loadFailed"
            maxlength="4096"
            :placeholder="
              editing ? 'Leave blank to keep the saved credential' : undefined
            "
        /></label>
      </div>
      <p v-if="endpoint" class="break-all text-sm text-muted-foreground">
        Approved host: {{ endpoint.host }}
      </p>
      <p class="max-w-prose text-sm text-muted-foreground">
        Testing uses a fixed synthetic prompt, with no customer conversation. To
        rotate a credential in use, add and test a replacement connection before
        switching. Saved credentials are never displayed.
      </p>
      <p v-if="editing" class="text-sm text-muted-foreground">
        Changing the approved endpoint requires a new credential. Saving
        connection changes requires a fresh connection test.
      </p>
      <Alert variant="info"
        ><Info aria-hidden="true" class="h-4 w-4" /><AlertDescription
          >Saving a connection does not verify it. Test the connection before
          assigning it to a chatbot.</AlertDescription
        ></Alert
      >
      <div class="flex flex-wrap gap-2">
        <Button
          type="submit"
          :disabled="
            !!busy || loading || loadFailed || !profileValid || uncertainSave
          "
          >{{ busy === 'save' ? 'Saving…' : 'Save connection' }}</Button
        ><Button
          v-if="editing"
          type="button"
          variant="ghost"
          :disabled="!!busy"
          @click="cancelEdit"
          >Cancel edit</Button
        >
      </div>
      <p
        v-if="uncertainSave"
        role="alert"
        class="text-sm text-red-300 light:text-red-700"
      >
        The save outcome is uncertain. Refresh connections and check for the
        saved profile before trying again. The entered credential has been
        cleared.
      </p>
    </form>

    <form
      class="min-w-0 space-y-4 border-t pt-5"
      aria-labelledby="ai-assignment-heading"
      @submit.prevent="saveAssignment"
    >
      <h4 id="ai-assignment-heading" class="font-semibold">
        Chatbot assignment
      </h4>
      <p class="max-w-prose text-sm text-muted-foreground">
        The organization default applies unless a WhatsApp account has its own
        assignment. Selecting a connection does not save it or enable AI
        Responses.
      </p>
      <div class="grid min-w-0 gap-4 sm:grid-cols-2">
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>Applies to</span
          ><select
            v-model="account"
            class="block w-full min-w-0 rounded-md border bg-background px-3 font-normal"
            :disabled="!!busy || loading || loadFailed"
          >
            <option :value="organizationDefault">Organization default</option>
            <option
              v-for="item in settings.accounts"
              :key="item.id"
              :value="item.id"
            >
              {{ item.name }}
            </option>
          </select></label
        >
        <label class="min-w-0 space-y-1 text-sm font-medium"
          ><span>Connection</span
          ><select
            v-model="selected"
            aria-label="Connection"
            class="block w-full min-w-0 rounded-md border bg-background px-3 font-normal"
            :disabled="!!busy || loading || loadFailed || !settings.can_write"
            @change="resetDisclosure"
          >
            <option :value="organizationDefault">
              {{
                account === organizationDefault
                  ? 'Use built-in AI settings'
                  : 'Inherit organization default'
              }}
            </option>
            <option
              v-for="profile in selectable"
              :key="profile.id"
              :value="profile.id"
              :disabled="!profile.ready || !profile.enabled"
            >
              {{ profile.name
              }}{{ profile.ready && profile.enabled ? '' : ' · unavailable' }}
            </option>
          </select></label
        >
      </div>
      <p v-if="inheritedProfile" class="text-sm text-muted-foreground">
        Inherits {{ inheritedProfile.name }} and its saved data-sharing choices:
        history {{ inherited?.include_history ? 'included' : 'off' }}, existing
        AI context {{ inherited?.include_context ? 'included' : 'off' }}. Change
        these at Organization default or choose an explicit connection for this
        account.
      </p>
      <div
        v-if="selectedProfile"
        class="space-y-3 rounded-md bg-muted/40 p-4"
        aria-labelledby="ai-data-disclosure"
      >
        <h5 id="ai-data-disclosure" class="text-sm font-semibold">
          What the model will receive
        </h5>
        <p class="max-w-prose text-sm">
          The current chatbot input or AI Response step prompt, plus configured
          system instructions, are sent to this connection. Additional
          conversation history and existing AI context are included only when
          explicitly enabled.
        </p>
        <p
          v-if="selectedEndpoint"
          class="break-all text-sm text-muted-foreground"
        >
          Destination: {{ selectedEndpoint.host }} · {{ selectedProfile.model }}
        </p>
        <label class="flex min-h-11 items-start gap-3 text-sm"
          ><input
            v-model="history"
            type="checkbox"
            class="mt-1"
            :disabled="!!busy || loading || loadFailed || !settings.can_write"
          />Include conversation history</label
        >
        <label class="flex min-h-11 items-start gap-3 text-sm"
          ><input
            v-model="context"
            type="checkbox"
            class="mt-1"
            :disabled="!!busy || loading || loadFailed || !settings.can_write"
          />Include existing AI context, including configured API results</label
        >
        <div class="space-y-2 border-t pt-3">
          <label
            v-if="settings.can_write"
            class="flex min-h-11 items-start gap-3 text-sm font-medium"
            ><input
              v-model="acknowledged"
              type="checkbox"
              class="mt-1"
              :disabled="!!busy || loading || loadFailed"
            />I acknowledge and approve the data shared with this AI
            connection.</label
          >
          <p class="text-sm text-muted-foreground">
            Review this disclosure again whenever the connection, scope or
            optional data changes. This approval does not replace your
            organization's privacy and data-processing obligations.
          </p>
        </div>
      </div>
      <p
        v-if="selectedProfile && !selectedProfile.ready"
        class="text-sm text-muted-foreground"
      >
        This connection needs a successful test of its current configuration
        before assignment.
      </p>
      <p
        v-if="selectedProfile && !acknowledged && settings.can_write"
        class="text-sm text-muted-foreground"
      >
        Review and acknowledge the data sharing to enable Save assignment.
      </p>
      <Button
        v-if="settings.can_write"
        type="submit"
        :disabled="!!busy || loading || !assignmentValid"
        >{{ busy === 'assignment' ? 'Saving…' : 'Save assignment' }}</Button
      >
    </form>
  </section>
</template>
<style scoped>
.ai-connections select,
.ai-connections :deep(input:not([type='checkbox'])),
.ai-connections :deep(button) {
  min-height: 44px;
}
.ai-connections select,
.ai-connections :deep(input:not([type='checkbox'])) {
  font-size: 16px;
}
</style>
