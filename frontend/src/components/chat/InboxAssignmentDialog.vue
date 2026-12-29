<script setup lang="ts">
import { useInboxDialogFocus } from '@/composables/useInboxDialogFocus'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import InboxAssignmentRate from './InboxAssignmentRate.vue'
import {
  inboxService,
  type InboxCase,
  type InboxCapacity,
} from '@/services/inbox'
const props = defineProps<{ account: string; contact: string }>(),
  open = defineModel<boolean>({ required: true }),
  emit = defineEmits<{ assigned: [value: InboxCase] }>()
const { t } = useI18n(),
  rows = ref<InboxCapacity[]>([]),
  current = ref<InboxCase>(),
  canOverride = ref(false),
  reason = ref(''),
  query = ref(''),
  busy = ref(false),
  loading = ref(false),
  error = ref(''),
  updated = ref('')
const overrideReview = ref<{
  agent: InboxCapacity
  reason: string
  caseID: string
  version: number
}>()
const overrideHeading = ref<HTMLElement>()
let generation = 0,
  timer: ReturnType<typeof setInterval> | undefined
const visible = computed(() =>
  rows.value.filter((row) =>
    row.name.toLocaleLowerCase().includes(query.value.toLocaleLowerCase()),
  ),
)
async function load() {
  const request = ++generation
  loading.value = true
  overrideReview.value = undefined
  try {
    const { data } = await inboxService.assignmentOptions(
      props.account,
      props.contact,
    )
    if (request !== generation) return
    rows.value = data.data.agents
    current.value = data.data.case
    canOverride.value = data.data.can_override
    updated.value = new Date().toLocaleTimeString()
    error.value = ''
  } catch {
    if (request === generation) error.value = t('inboxCapacity.loadError')
  } finally {
    if (request === generation) loading.value = false
  }
}
watch(
  () => [open.value, props.account, props.contact],
  () => {
    generation++
    clearInterval(timer)
    if (open.value) {
      rows.value = []
      current.value = undefined
      reason.value = ''
      query.value = ''
      error.value = ''
      canOverride.value = false
      overrideReview.value = undefined
      void load()
      timer = setInterval(() => {
        if (
          !busy.value &&
          !overrideReview.value &&
          document.visibilityState === 'visible'
        )
          void load()
      }, 30000)
    }
  },
)
onUnmounted(() => {
  generation++
  clearInterval(timer)
})
async function assign(id: string | null, overrideReason?: string) {
  if (
    !open.value ||
    !current.value ||
    busy.value ||
    loading.value ||
    error.value
  )
    return
  const request = generation,
    account = props.account,
    contact = props.contact
  busy.value = true
  error.value = ''
  try {
    const { data } = await inboxService.assignConversation(
      account,
      contact,
      current.value.id,
      current.value.version,
      id,
      overrideReason,
    )
    if (request !== generation) return
    emit('assigned', data.data.case)
    open.value = false
  } catch {
    if (request === generation) {
      overrideReview.value = undefined
      error.value = t('inboxQuality.assignmentChanged')
    }
  } finally {
    busy.value = false
  }
}

const restoreDialogFocus = useInboxDialogFocus(open)
function blocked(row: InboxCapacity) {
  if (row.assignment_reason === 'permission_required') return true
  if (current.value?.assignee_id === row.agent_id) return false
  const limited =
    row.assignment_reason === 'rate_limited' ||
    (row.max_active > 0 && row.active >= row.max_active)
  return limited && (!canOverride.value || !reason.value.trim())
}
function limited(row: InboxCapacity) {
  return (
    current.value?.assignee_id !== row.agent_id &&
    (row.assignment_reason === 'rate_limited' ||
      (row.max_active > 0 && row.active >= row.max_active))
  )
}
async function choose(row: InboxCapacity) {
  if (
    busy.value ||
    loading.value ||
    error.value ||
    blocked(row) ||
    !current.value
  )
    return
  if (!limited(row)) return assign(row.agent_id)
  if (!canOverride.value || !reason.value.trim()) return
  overrideReview.value = {
    agent: { ...row },
    reason: reason.value.trim(),
    caseID: current.value.id,
    version: current.value.version,
  }
  await nextTick()
  overrideHeading.value?.focus()
}
async function cancelOverride() {
  const id = overrideReview.value?.agent.agent_id
  overrideReview.value = undefined
  await nextTick()
  if (id) document.getElementById('inbox-assign-' + id)?.focus()
}
async function confirmOverride() {
  const selection = overrideReview.value
  if (
    !selection ||
    !canOverride.value ||
    selection.reason !== reason.value.trim() ||
    selection.caseID !== current.value?.id ||
    selection.version !== current.value.version
  )
    return
  await assign(selection.agent.agent_id, selection.reason)
}
</script>
<template>
  <Dialog
    :open="open"
    @update:open="
      (value) => {
        if (!busy) open = value
      }
    "
    ><DialogContent
      @close-auto-focus="restoreDialogFocus"
      class="inbox-ui max-h-[85dvh] overflow-auto sm:max-w-lg"
      ><DialogHeader
        ><DialogTitle>{{ t('inboxQuality.assignCase') }}</DialogTitle
        ><DialogDescription>{{
          t('inboxQuality.assignCaseHelp')
        }}</DialogDescription></DialogHeader
      >
      <div v-if="error" role="alert" class="inbox-notice">
        {{ error
        }}<Button variant="outline" size="sm" :disabled="busy" @click="load">{{
          t('common.retry')
        }}</Button>
      </div>
      <p v-if="loading && !rows.length" role="status">
        {{ t('common.loading') }}
      </p>
      <section
        v-if="overrideReview"
        class="space-y-4"
        aria-labelledby="inbox-override-heading"
      >
        <h3
          id="inbox-override-heading"
          ref="overrideHeading"
          tabindex="-1"
          class="font-medium"
        >
          {{ t('inboxRouting.overrideTitle') }}
        </h3>
        <div class="inbox-applied-routing text-sm">
          <p class="font-medium">{{ overrideReview.agent.name }}</p>
          <p class="inbox-caption mt-1">
            {{
              t('inboxRouting.overrideCase', {
                id: overrideReview.caseID,
                account,
              })
            }}
          </p>
          <p
            v-if="
              overrideReview.agent.max_active > 0 &&
              overrideReview.agent.active >= overrideReview.agent.max_active
            "
            class="mt-2"
          >
            {{ t('inboxQuality.atCapacity') }} ·
            {{ overrideReview.agent.active }} /
            {{ overrideReview.agent.max_active }}
          </p>
          <InboxAssignmentRate :row="overrideReview.agent" />
        </div>
        <div>
          <h4 class="text-sm font-medium">{{ t('inboxCapacity.override') }}</h4>
          <p class="mt-1 break-words text-sm">{{ overrideReview.reason }}</p>
        </div>
        <p class="inbox-caption">{{ t('inboxRouting.overrideRechecks') }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <Button variant="outline" :disabled="busy" @click="cancelOverride">{{
            t('common.cancel')
          }}</Button>
          <Button
            :disabled="busy || !canOverride || !!error"
            @click="confirmOverride"
            >{{
              t(busy ? 'common.saving' : 'inboxRouting.confirmOverride')
            }}</Button
          >
        </div>
      </section>
      <template v-else>
        <div class="flex items-end gap-2">
          <label class="inbox-label grow"
            >{{ t('chat.searchUsers') }}<input v-model="query" /></label
          ><Button
            size="sm"
            variant="outline"
            :disabled="loading || busy"
            @click="load"
            >{{ t('inboxQuality.refresh') }}</Button
          >
        </div>
        <p v-if="updated" class="inbox-caption" role="status">
          {{ t('inboxQuality.lastUpdated', { time: updated }) }}
        </p>
        <p v-if="current?.status === 'resolved'" class="inbox-notice">
          {{ t('inboxQuality.assignResolved') }}
        </p>
        <label
          v-if="canOverride && current?.status !== 'resolved'"
          class="inbox-label"
          >{{ t('inboxCapacity.override')
          }}<input v-model="reason" maxlength="500" /><span
            class="inbox-caption"
            >{{ t('inboxQuality.overrideHelp') }}</span
          ></label
        >
        <ul class="inbox-list">
          <li v-for="row in visible" :key="row.agent_id">
            <Button
              variant="ghost"
              class="h-auto min-h-12 w-full justify-between gap-3 whitespace-normal py-3"
              :id="'inbox-assign-' + row.agent_id"
              :disabled="
                busy ||
                loading ||
                !!error ||
                current?.status === 'resolved' ||
                blocked(row)
              "
              @click="choose(row)"
              ><span class="min-w-0 flex-1 text-left"
                ><span class="block">{{ row.name }}</span
                ><span class="inbox-caption"
                  >{{
                    t(
                      row.available
                        ? 'inboxCapacity.available'
                        : 'inboxCapacity.unavailable',
                    )
                  }}
                  · {{ row.active }} /
                  {{ row.max_active || t('inboxCapacity.unlimited') }}</span
                ><span
                  v-if="row.max_active > 0 && row.active >= row.max_active"
                  class="inbox-caption block"
                  >{{ t('inboxQuality.atCapacity') }}</span
                ><InboxAssignmentRate :row="row" /></span
              ><span
                v-if="current?.assignee_id === row.agent_id"
                class="inbox-badge"
                >{{ t('inboxQuality.currentOwner') }}</span
              ></Button
            >
          </li>
        </ul>
        <p v-if="!loading && !visible.length" class="inbox-caption">
          {{ t('chat.noUsersFound') }}
        </p>
        <Button
          v-if="current?.assignee_id && current.status !== 'resolved'"
          variant="outline"
          :disabled="busy || loading || !!error"
          @click="assign(null)"
          >{{ t('chat.unassignContact') }}</Button
        >
      </template>
    </DialogContent></Dialog
  >
</template>
