<script setup lang="ts">
import { useInboxDialogFocus } from '@/composables/useInboxDialogFocus'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useInboxViewerContext } from '@/composables/useInboxViewerContext'
import { isInboxAccessFailure } from '@/lib/inboxAccess'
import { useI18n } from 'vue-i18n'
import { useInboxDraftGuard } from '@/composables/useInboxDraftGuard'
import UnsavedChangesDialog from '@/components/shared/UnsavedChangesDialog.vue'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  inboxService,
  type CapacityPreset,
  type CapacityChange,
} from '@/services/inbox'
const props = defineProps<{
  team: string
  account: string
  accountName?: string
  teamName?: string
  agents: string[]
}>()
const emit = defineEmits<{ applied: [] }>()
const viewer = useInboxViewerContext()
const scope = computed(() =>
  JSON.stringify([
    viewer.value,
    props.team,
    props.account,
    [...props.agents].sort(),
  ]),
)
const { t } = useI18n()
const presets = ref<CapacityPreset[]>([]),
  selected = ref(''),
  name = ref(''),
  maximum = ref(0)
const editing = ref(false),
  busy = ref(false),
  error = ref(''),
  reviewing = ref(false)
const changes = ref<CapacityChange[]>([]),
  confirmation = ref(''),
  baseline = ref(''),
  removing = ref(false)
type PreviewTarget = {
  preset: string
  team: string
  account: string
  agents: string[]
  scope: string
}
const previewTarget = ref<PreviewTarget>()
const draft = () => JSON.stringify([name.value, maximum.value])
const dirty = computed(() => editing.value && draft() !== baseline.value)
const { discardOpen, confirmDiscard, cancelDiscard, requestDiscard } =
  useInboxDraftGuard(() => dirty.value)
defineExpose({ confirmLeave: requestDiscard })
let operation = 0,
  listGeneration = 0,
  previewGeneration = 0
const beginOperation = () => {
  busy.value = true
  return ++operation
}
const finishOperation = (request: number) => {
  if (request === operation) busy.value = false
}
const current = (request: number, context: string) =>
  request === operation && context === viewer.value
function invalidatePreview() {
  previewGeneration++
  reviewing.value = false
  confirmation.value = ''
  previewTarget.value = undefined
  changes.value = []
}
watch(scope, () => {
  const hadReview = reviewing.value
  invalidatePreview()
  if (hadReview) error.value = t('inboxQuality.presetChanged')
})
watch(selected, invalidatePreview)
watch(viewer, () => {
  operation++
  listGeneration++
  invalidatePreview()
  presets.value = []
  selected.value = ''
  name.value = ''
  maximum.value = 0
  baseline.value = ''
  editing.value = false
  removing.value = false
  error.value = ''
  busy.value = false
  cancelDiscard()
  void load()
})
onUnmounted(() => {
  operation++
  listGeneration++
  previewGeneration++
})
async function load() {
  const request = ++listGeneration,
    context = viewer.value
  try {
    const response = await inboxService.capacityPresets()
    if (request !== listGeneration || context !== viewer.value) return
    presets.value = response.data.data.presets
    error.value = ''
  } catch (problem) {
    if (request !== listGeneration || context !== viewer.value) return
    if (isInboxAccessFailure(problem)) {
      presets.value = []
      selected.value = ''
      editing.value = false
      name.value = ''
      maximum.value = 0
      baseline.value = ''
      invalidatePreview()
      cancelDiscard()
    }
    error.value = t('inboxQuality.presetLoadError')
  }
}
function edit() {
  if (busy.value) return
  const preset = presets.value.find((item) => item.id === selected.value)
  name.value = preset?.name ?? ''
  maximum.value = preset?.max_active ?? 0
  editing.value = true
  baseline.value = draft()
  invalidatePreview()
}
async function save() {
  if (busy.value) return
  const request = beginOperation(),
    context = viewer.value
  error.value = ''
  try {
    const response = await inboxService.saveCapacityPreset(
      { name: name.value.trim(), max_active: maximum.value },
      selected.value || undefined,
    )
    if (!current(request, context)) return
    selected.value = response.data.data.preset.id
    editing.value = false
    await load()
  } catch {
    if (current(request, context)) error.value = t('inboxCapacity.saveError')
  } finally {
    finishOperation(request)
  }
}
async function preview() {
  if (!selected.value || busy.value || dirty.value) return
  const request = beginOperation(),
    generation = ++previewGeneration,
    context = viewer.value
  const target: PreviewTarget = {
    preset: selected.value,
    team: props.team,
    account: props.account,
    agents: [...props.agents],
    scope: scope.value,
  }
  error.value = ''
  try {
    const { data } = await inboxService.previewCapacityPreset(target.preset, {
      team_id: target.team,
      account_id: target.account,
      agent_ids: target.agents,
    })
    if (
      !current(request, context) ||
      generation !== previewGeneration ||
      target.scope !== scope.value ||
      target.preset !== selected.value
    )
      return
    if (!Array.isArray(data.data.changes) || !data.data.confirmation)
      throw new Error('Invalid capacity preview')
    changes.value = data.data.changes
    confirmation.value = data.data.confirmation
    previewTarget.value = target
    reviewing.value = true
  } catch {
    if (current(request, context) && generation === previewGeneration)
      error.value = t('inboxCapacity.loadError')
  } finally {
    finishOperation(request)
  }
}
async function apply() {
  const target = previewTarget.value
  if (
    busy.value ||
    !reviewing.value ||
    !confirmation.value ||
    !target ||
    target.scope !== scope.value ||
    target.preset !== selected.value
  )
    return
  const request = beginOperation(),
    context = viewer.value
  error.value = ''
  try {
    await inboxService.applyCapacityPreset(target.preset, {
      team_id: target.team,
      account_id: target.account,
      agent_ids: [...target.agents],
      confirmation: confirmation.value,
    })
    if (!current(request, context) || target.scope !== scope.value) return
    invalidatePreview()
    emit('applied')
  } catch {
    if (current(request, context) && target.scope === scope.value) {
      error.value = t('inboxQuality.presetChanged')
      invalidatePreview()
    }
  } finally {
    finishOperation(request)
  }
}
onMounted(load)
const restoreDialogFocus = useInboxDialogFocus(reviewing)
function changePreset(event: Event) {
  const control = event.target as HTMLSelectElement
  const next = control.value
  control.value = selected.value
  requestDiscard(() => {
    selected.value = next
    editing.value = false
    invalidatePreview()
  })
}
async function remove() {
  if (!selected.value || busy.value) return
  const request = beginOperation(),
    context = viewer.value,
    target = selected.value
  error.value = ''
  try {
    await inboxService.deleteCapacityPreset(target)
    if (!current(request, context)) return
    selected.value = ''
    editing.value = false
    removing.value = false
    invalidatePreview()
    await load()
  } catch {
    if (current(request, context))
      error.value = t('inboxReview.presetDeleteError')
  } finally {
    finishOperation(request)
  }
}
</script>
<template>
  <UnsavedChangesDialog
    :open="discardOpen"
    @leave="confirmDiscard"
    @stay="cancelDiscard"
  />
  <AlertDialog
    :open="removing"
    @update:open="
      (value) => {
        if (!busy) removing = value
      }
    "
    ><AlertDialogContent
      ><AlertDialogHeader
        ><AlertDialogTitle>{{ t('inboxReview.removePreset') }}</AlertDialogTitle
        ><AlertDialogDescription>{{
          t('inboxReview.removePresetHelp')
        }}</AlertDialogDescription></AlertDialogHeader
      >
      <p v-if="error" role="alert" class="text-sm text-destructive">
        {{ error }}
      </p>
      <AlertDialogFooter
        ><AlertDialogCancel :disabled="busy">{{
          t('common.cancel')
        }}</AlertDialogCancel
        ><AlertDialogAction :disabled="busy" @click.prevent="remove">{{
          t('common.remove')
        }}</AlertDialogAction></AlertDialogFooter
      ></AlertDialogContent
    ></AlertDialog
  >
  <details class="inbox-subsection inbox-capacity-presets">
    <summary class="min-h-10 cursor-pointer py-2 font-medium">
      {{ t('inboxQuality.capacityPresets') }}
      <span class="inbox-caption block font-normal mt-1">{{
        t('inboxReview.presetSummary')
      }}</span>
    </summary>
    <p class="inbox-caption my-3">{{ t('inboxQuality.presetHelp') }}</p>
    <p v-if="error" role="alert" class="inbox-notice">
      {{ error }}
      <Button size="sm" variant="outline" @click="load">{{
        t('common.retry')
      }}</Button>
    </p>
    <div class="flex flex-wrap items-end gap-2">
      <label class="inbox-label grow"
        >{{ t('inboxQuality.capacityPresets')
        }}<select :value="selected" :disabled="busy" @change="changePreset">
          <option value="">{{ t('inboxQuality.newPreset') }}</option>
          <option v-for="preset in presets" :key="preset.id" :value="preset.id">
            {{ preset.name }} ·
            {{ preset.max_active || t('inboxCapacity.unlimited') }}
          </option>
        </select></label
      ><Button
        variant="outline"
        size="sm"
        :disabled="busy"
        @click="requestDiscard(edit)"
        >{{ t(selected ? 'common.edit' : 'common.add') }}</Button
      ><Button
        v-if="selected"
        size="sm"
        variant="outline"
        :disabled="busy"
        @click="
          requestDiscard(() => {
            editing = false
            error = ''
            removing = true
          })
        "
        >{{ t('common.remove') }}</Button
      ><Button
        size="sm"
        :disabled="!selected || busy || dirty || !agents.length"
        @click="preview"
        >{{ t('inboxQuality.previewApply') }}</Button
      >
    </div>
    <form v-if="editing" class="mt-4 grid gap-3" @submit.prevent="save">
      <label class="inbox-label"
        >{{ t('inboxQuality.presetName')
        }}<input v-model="name" required maxlength="100" /></label
      ><label class="inbox-label"
        >{{ t('inboxUX.capacityLimit')
        }}<input
          v-model.number="maximum"
          type="number"
          min="0"
          max="10000"
          required
        /><span class="inbox-caption">{{
          t('inboxReview.unlimitedInput')
        }}</span></label
      >
      <div class="flex gap-2">
        <Button size="sm" :disabled="busy">{{ t('common.save') }}</Button
        ><Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="busy"
          @click="
            requestDiscard(() => {
              editing = false
            })
          "
          >{{ t('common.cancel') }}</Button
        >
      </div>
    </form>
  </details>
  <Dialog
    :open="reviewing"
    @update:open="
      (value) => {
        if (!busy) reviewing = value
      }
    "
    ><DialogContent
      @close-auto-focus="restoreDialogFocus"
      class="inbox-ui max-h-[85dvh] overflow-auto"
      ><DialogHeader
        ><DialogTitle>{{ t('inboxQuality.previewApply') }}</DialogTitle
        ><DialogDescription>{{
          t('inboxQuality.presetHelp')
        }}</DialogDescription></DialogHeader
      >
      <dl class="inbox-identity-summary">
        <div>
          <dt>{{ t('inboxQueue.account') }}</dt>
          <dd>{{ accountName || account }}</dd>
        </div>
        <div>
          <dt>{{ t('inboxQueue.team') }}</dt>
          <dd>{{ teamName || team }}</dd>
        </div>
      </dl>
      <ul class="grid gap-2">
        <li
          v-for="change in changes"
          :key="change.agent_id"
          class="flex justify-between gap-3"
        >
          <span>{{ change.name }}</span
          ><span class="tabular-nums"
            >{{ change.before || t('inboxCapacity.unlimited') }} →
            {{ change.after || t('inboxCapacity.unlimited') }}</span
          >
        </li>
      </ul>
      <DialogFooter
        ><Button
          variant="outline"
          :disabled="busy"
          @click="reviewing = false"
          >{{ t('common.cancel') }}</Button
        ><Button :disabled="busy" @click="apply">{{
          t('inboxQueue.apply')
        }}</Button></DialogFooter
      ></DialogContent
    ></Dialog
  >
</template>
