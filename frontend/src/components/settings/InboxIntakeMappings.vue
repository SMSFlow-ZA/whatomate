<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { ArrowLeft, Info, Plus, Search, Trash2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import UnsavedChangesDialog from '@/components/shared/UnsavedChangesDialog.vue'
import { useInboxDraftGuard } from '@/composables/useInboxDraftGuard'
import { useInboxViewerContext } from '@/composables/useInboxViewerContext'
import { useAuthStore } from '@/stores/auth'
import { inboxService, type FieldDefinition } from '@/services/inbox'
import {
  inboxIntake,
  type IntakeMapping,
  type IntakeMappingInput,
} from '@/services/inboxIntake'

const { t } = useI18n(),
  auth = useAuthStore(),
  viewer = useInboxViewerContext()
const allowed = computed(
  () =>
    ['settings.general', 'flows.chatbot', 'chat', 'contacts'].every(
      (resource) => auth.hasPermission(resource, 'write'),
    ) && auth.hasPermission('contacts', 'read'),
)
const items = ref<IntakeMapping[]>([]),
  definitions = ref<FieldDefinition[]>([])
const loading = ref(false),
  failed = ref(false),
  busy = ref(false),
  editing = ref(false),
  conflict = ref(false),
  more = ref(false)
const selected = ref(''),
  query = ref(''),
  error = ref(''),
  baseline = ref('')
const heading = ref<HTMLElement>()
const touchedAnswers = ref(new Set<number>()),
  consentTouched = ref(false)
let generation = 0,
  mutation = 0,
  originID = 'intake-new-mapping'
const defaults = (): IntakeMappingInput => ({
  revision: 0,
  name: '',
  description: '',
  consent_key: 'consent',
  enabled: false,
  fields: [],
})
const form = ref(defaults())
const visible = computed(() =>
  items.value.filter((item) =>
    item.name.toLocaleLowerCase().includes(query.value.toLocaleLowerCase()),
  ),
)
const keyValid = (key: string) =>
  /^[a-z][a-z0-9_]{0,63}$/.test(key) && key !== 'flow_token'
const valid = computed(() => {
  const value = form.value
  return (
    !!value.name.trim() &&
    keyValid(value.consent_key) &&
    value.fields.length > 0 &&
    value.fields.length <= 20 &&
    new Set(value.fields.map((field) => field.input)).size ===
      value.fields.length &&
    new Set(value.fields.map((field) => field.definition_id)).size ===
      value.fields.length &&
    value.fields.every(
      (field) =>
        keyValid(field.input) &&
        definitions.value.some(
          (d) => d.id === field.definition_id && !d.archived_at,
        ),
    )
  )
})
const { discardOpen, confirmDiscard, cancelDiscard, requestDiscard } =
  useInboxDraftGuard(
    () => editing.value && JSON.stringify(form.value) !== baseline.value,
  )
function confirmLeave(action: () => void) {
  if (!busy.value) requestDiscard(action)
}
defineExpose({ confirmLeave })
async function load() {
  const request = ++generation,
    context = viewer.value
  loading.value = true
  failed.value = false
  try {
    const [reply, fields] = await Promise.all([
      inboxIntake.list(),
      inboxService.fieldDefinitions(),
    ])
    if (request !== generation || context !== viewer.value) return
    items.value = reply.data.data.mappings
    more.value = reply.data.data.has_more
    definitions.value = fields.data.data.definitions
  } catch {
    if (request === generation && context === viewer.value) {
      failed.value = true
      items.value = []
      definitions.value = []
    }
  } finally {
    if (request === generation && context === viewer.value)
      loading.value = false
  }
}
function begin(item?: IntakeMapping) {
  if (
    busy.value ||
    loading.value ||
    failed.value ||
    more.value ||
    !allowed.value
  )
    return
  originID = item ? 'intake-edit-' + item.id : 'intake-new-mapping'
  confirmLeave(async () => {
    selected.value = item?.id ?? ''
    form.value = item
      ? {
          revision: item.revision,
          name: item.name,
          description: item.description,
          consent_key: item.consent_key,
          enabled: item.enabled,
          fields: item.fields.map((field) => ({ ...field })),
        }
      : defaults()
    baseline.value = JSON.stringify(form.value)
    editing.value = true
    error.value = ''
    conflict.value = false
    touchedAnswers.value = new Set()
    consentTouched.value = false
    await nextTick()
    heading.value?.focus()
  })
}
function close() {
  confirmLeave(async () => {
    editing.value = false
    await nextTick()
    restoreListFocus()
  })
}
function restoreListFocus() {
  // The list is remounted after editing; its previous DOM nodes are detached.
  // Reacquire the logical trigger, falling back when a filter/permission change
  // has removed that row. Disabled buttons cannot receive focus.
  const trigger = document.getElementById(originID)
  const create = document.getElementById('intake-new-mapping')
  if (trigger instanceof HTMLButtonElement && !trigger.disabled) trigger.focus()
  else if (create instanceof HTMLButtonElement && !create.disabled)
    create.focus()
  else heading.value?.focus()
}
async function save() {
  if (
    busy.value ||
    loading.value ||
    failed.value ||
    more.value ||
    !allowed.value ||
    !valid.value ||
    conflict.value
  )
    return
  const request = ++mutation,
    context = viewer.value
  busy.value = true
  error.value = ''
  let restoreFocus = false
  const input = JSON.parse(JSON.stringify(form.value)) as IntakeMappingInput
  try {
    if (selected.value) await inboxIntake.update(selected.value, input)
    else await inboxIntake.create({ ...input, enabled: false })
    if (request !== mutation || context !== viewer.value) return
    editing.value = false
    await load()
    if (request !== mutation || context !== viewer.value) return
    toast.success(t('settings.saved'))
    restoreFocus = true
  } catch (problem) {
    if (request !== mutation || context !== viewer.value) return
    conflict.value = isAxiosError(problem) && problem.response?.status === 409
    error.value = t(
      conflict.value
        ? 'inboxIntake.mappingConflict'
        : 'inboxIntake.mappingSaveFailed',
    )
  } finally {
    if (request === mutation && context === viewer.value) {
      busy.value = false
      if (restoreFocus) {
        await nextTick()
        restoreListFocus()
      }
    }
  }
}
function reloadLatest() {
  confirmLeave(async () => {
    const id = selected.value,
      context = viewer.value
    await load()
    if (context !== viewer.value || !editing.value || failed.value) return
    const item = items.value.find((item) => item.id === id)
    // The user has explicitly accepted discarding the stale draft.
    baseline.value = JSON.stringify(form.value)
    if (item) begin(item)
    else editing.value = false
  })
}
async function disable(item: IntakeMapping) {
  if (busy.value || !allowed.value) return
  const request = ++mutation,
    context = viewer.value
  busy.value = true
  error.value = ''
  try {
    await inboxIntake.disable(item.id, item.revision)
    if (request !== mutation || context !== viewer.value) return
    await load()
  } catch (problem) {
    if (request !== mutation || context !== viewer.value) return
    error.value = t(
      isAxiosError(problem) && problem.response?.status === 409
        ? 'inboxIntake.mappingConflict'
        : 'inboxIntake.mappingSaveFailed',
    )
  } finally {
    if (request === mutation && context === viewer.value) busy.value = false
  }
}
function answerProblem(index: number) {
  const field = form.value.fields[index]
  if (!field) return ''
  if (!keyValid(field.input)) return t('inboxIntake.answerNameInvalid')
  if (
    form.value.fields.some(
      (other, i) => i !== index && other.input === field.input,
    )
  )
    return t('inboxIntake.answerNameDuplicate')
  if (
    !definitions.value.some(
      (d) => d.id === field.definition_id && !d.archived_at,
    )
  )
    return t('inboxIntake.answerFieldInvalid')
  if (
    form.value.fields.some(
      (other, i) => i !== index && other.definition_id === field.definition_id,
    )
  )
    return t('inboxIntake.answerFieldDuplicate')
  return ''
}
function touchAnswer(event: FocusEvent, index: number) {
  // Moving between an answer name, destination and required flag is still
  // editing one row. Do not announce an unfinished row as an error mid-entry.
  if (
    event.relatedTarget instanceof Node &&
    (event.currentTarget as HTMLElement).contains(event.relatedTarget)
  )
    return
  touchedAnswers.value.add(index)
}
async function addAnswer() {
  if (busy.value || loading.value || form.value.fields.length >= 20) return
  form.value.fields.push({ input: '', definition_id: '', required: false })
  await nextTick()
  document
    .getElementById('intake-answer-' + (form.value.fields.length - 1))
    ?.focus()
}
async function removeAnswer(index: number) {
  if (busy.value || loading.value) return
  form.value.fields.splice(index, 1)
  touchedAnswers.value = new Set()
  await nextTick()
  const next = document.getElementById(
    'intake-answer-' + Math.min(index, form.value.fields.length - 1),
  )
  ;(next ?? document.getElementById('intake-add-answer'))?.focus()
}
watch(
  viewer,
  () => {
    generation++
    mutation++
    cancelDiscard()
    editing.value = false
    busy.value = false
    selected.value = ''
    error.value = ''
    conflict.value = false
    touchedAnswers.value = new Set()
    consentTouched.value = false
    items.value = []
    definitions.value = []
    form.value = defaults()
    if (allowed.value) void load()
  },
  { immediate: true },
)
onUnmounted(() => {
  generation++
  mutation++
})
</script>
<template>
  <UnsavedChangesDialog
    :open="discardOpen"
    @leave="confirmDiscard"
    @stay="cancelDiscard"
  />
  <section
    v-if="allowed"
    class="inbox-intake"
    aria-labelledby="intake-mappings-heading"
  >
    <template v-if="!editing">
      <div class="inbox-toolbar">
        <div>
          <h2
            id="intake-mappings-heading"
            ref="heading"
            tabindex="-1"
            class="font-semibold"
          >
            {{ t('inboxIntake.mappings') }}
          </h2>
          <p class="inbox-caption mt-1">{{ t('inboxIntake.mappingsHelp') }}</p>
        </div>
        <Button
          id="intake-new-mapping"
          :disabled="loading || failed || more || busy"
          @click="begin()"
          ><Plus class="mr-2 h-4 w-4" aria-hidden="true" />{{
            t('inboxIntake.newMapping')
          }}</Button
        >
      </div>
      <div v-if="error" role="alert" class="inbox-notice mb-4">
        {{ error
        }}<Button variant="outline" :disabled="busy" @click="load">{{
          t('common.refresh')
        }}</Button>
      </div>
      <p v-if="loading" role="status" class="inbox-caption">
        {{ t('common.loading') }}
      </p>
      <div v-else-if="failed" role="alert" class="inbox-notice">
        {{ t('inboxIntake.mappingLoadFailed')
        }}<Button variant="outline" @click="load">{{
          t('common.retry')
        }}</Button>
      </div>
      <template v-else>
        <p v-if="more" role="alert" class="inbox-notice">
          {{ t('inboxIntake.incompleteMappings') }}
        </p>
        <label class="inbox-search mb-4"
          ><Search class="h-4 w-4" aria-hidden="true" /><input
            v-model="query"
            class="placeholder:text-muted-foreground"
            :aria-label="t('inboxIntake.searchMappings')"
            :placeholder="t('inboxIntake.searchMappings')"
        /></label>
        <div class="inbox-information intake-information mb-4" role="note">
          <Info aria-hidden="true" />
          <p>{{ t('inboxIntake.disabledNotice') }}</p>
        </div>
        <div class="inbox-panel">
          <ul v-if="visible.length" class="inbox-list">
            <li v-for="item in visible" :key="item.id" class="inbox-list-row">
              <div class="inbox-list-copy">
                <p class="inbox-list-title">{{ item.name }}</p>
                <p class="inbox-caption mt-1">
                  {{
                    item.description ||
                    t('inboxIntake.mappingSummary', {
                      count: item.fields.length,
                    })
                  }}
                </p>
                <p
                  v-if="item.unavailable_fields?.length"
                  class="mt-1 text-sm text-destructive"
                >
                  {{ t('inboxIntake.mappingFieldsUnavailable') }}
                </p>
              </div>
              <span class="inbox-badge">{{
                t(item.enabled ? 'inboxIntake.enabled' : 'inboxIntake.disabled')
              }}</span>
              <Button
                v-if="item.enabled"
                variant="outline"
                size="sm"
                :disabled="busy"
                :aria-label="t('inboxIntake.disableNamed', { name: item.name })"
                @click="disable(item)"
                >{{ t('inboxIntake.disable') }}</Button
              >
              <Button
                :id="'intake-edit-' + item.id"
                variant="outline"
                size="sm"
                :disabled="busy"
                @click="begin(item)"
                >{{ t('common.edit') }}</Button
              >
            </li>
          </ul>
          <div v-else class="inbox-empty">
            <h3>
              {{ t(query ? 'inboxUX.noMatches' : 'inboxIntake.noMappings') }}
            </h3>
            <p>
              {{
                t(
                  query
                    ? 'inboxIntake.noMatchingMappingsHelp'
                    : 'inboxIntake.emptyMappingsHelp',
                )
              }}
            </p>
            <Button v-if="query" variant="outline" @click="query = ''">{{
              t('common.clear')
            }}</Button>
            <Button
              v-else
              variant="outline"
              :disabled="more || busy"
              @click="begin()"
              >{{ t('inboxIntake.newMapping') }}</Button
            >
          </div>
        </div>
      </template>
    </template>
    <template v-else>
      <Button
        variant="ghost"
        size="sm"
        class="mb-4 -ml-2"
        :disabled="busy"
        @click="close"
        ><ArrowLeft class="mr-2 h-4 w-4" aria-hidden="true" />{{
          t('inboxIntake.backToMappings')
        }}</Button
      >
      <form
        class="inbox-form intake-form"
        :aria-busy="busy || loading"
        @submit.prevent="save"
      >
        <header class="intake-editor-heading">
          <h2 id="intake-mappings-heading" ref="heading" tabindex="-1">
            {{
              t(selected ? 'inboxIntake.editMapping' : 'inboxIntake.newMapping')
            }}
          </h2>
          <p class="inbox-caption">{{ t('inboxIntake.mappingsHelp') }}</p>
        </header>
        <p v-if="loading" role="status" class="inbox-caption">
          {{ t('common.loading') }}
        </p>
        <div v-if="failed" role="alert" class="inbox-notice">
          <p>{{ t('inboxIntake.mappingLoadFailed') }}</p>
          <Button
            type="button"
            variant="outline"
            :disabled="loading"
            @click="load"
            >{{ t('common.retry') }}</Button
          >
        </div>
        <p v-if="more" role="alert" class="inbox-notice">
          {{ t('inboxIntake.incompleteMappings') }}
        </p>
        <div v-if="error" role="alert" class="inbox-notice">
          {{ error
          }}<Button
            v-if="conflict"
            type="button"
            variant="outline"
            @click="reloadLatest"
            >{{ t('inboxIntake.reload') }}</Button
          >
        </div>
        <fieldset :disabled="busy || loading" class="intake-editor-sections">
          <section
            class="inbox-review-card intake-card"
            aria-labelledby="intake-details-heading"
          >
            <h3 id="intake-details-heading" class="inbox-section-heading">
              {{ t('inboxIntake.mappingDetails') }}
            </h3>
            <label class="inbox-label"
              >{{ t('common.name')
              }}<input v-model.trim="form.name" required maxlength="100"
            /></label>
            <label class="inbox-label"
              >{{ t('common.description')
              }}<textarea
                v-model="form.description"
                rows="3"
                maxlength="1000"
              />
            </label>
          </section>
          <section
            class="inbox-review-card intake-card"
            aria-labelledby="intake-consent-heading"
          >
            <h3 id="intake-consent-heading" class="inbox-section-heading">
              {{ t('inboxIntake.consentConfiguration') }}
            </h3>
            <label class="inbox-label"
              >{{ t('inboxIntake.consentKey')
              }}<input
                v-model="form.consent_key"
                required
                pattern="[a-z][a-z0-9_]{0,63}"
                maxlength="64"
                :aria-invalid="consentTouched && !keyValid(form.consent_key)"
                :aria-describedby="
                  'intake-consent-help' +
                  (consentTouched && !keyValid(form.consent_key)
                    ? ' intake-consent-error'
                    : '')
                "
                @blur="consentTouched = true"
            /></label>
            <p
              v-if="consentTouched && !keyValid(form.consent_key)"
              id="intake-consent-error"
              class="intake-field-error"
              role="alert"
            >
              {{ t('inboxIntake.answerNameInvalid') }}
            </p>
            <div
              id="intake-consent-help"
              class="inbox-information intake-information"
              role="note"
            >
              <Info aria-hidden="true" />
              <p>{{ t('inboxIntake.consentHelp') }}</p>
            </div>
          </section>
          <section
            class="inbox-review-card intake-card"
            aria-labelledby="intake-answers-heading"
          >
            <h3 id="intake-answers-heading" class="inbox-section-heading">
              {{ t('inboxIntake.mapAnswers') }}
            </h3>
            <p id="intake-answers-help" class="inbox-caption">
              {{ t('inboxIntake.mapAnswersHelp') }}
            </p>
            <div
              v-for="(field, index) in form.fields"
              :key="index"
              class="intake-answer-row"
              @focusout="touchAnswer($event, index)"
            >
              <div class="inbox-grid">
                <label class="inbox-label"
                  >{{ t('inboxIntake.answerName', { number: index + 1 })
                  }}<input
                    :id="'intake-answer-' + index"
                    v-model="field.input"
                    :aria-invalid="
                      touchedAnswers.has(index) && !!answerProblem(index)
                    "
                    :aria-describedby="
                      'intake-answers-help' +
                      (touchedAnswers.has(index) && answerProblem(index)
                        ? ' intake-answer-error-' + index
                        : '')
                    "
                    required
                    pattern="[a-z][a-z0-9_]{0,63}"
                    maxlength="64"
                /></label>
                <label class="inbox-label"
                  >{{ t('inboxIntake.destinationField', { number: index + 1 })
                  }}<select
                    v-model="field.definition_id"
                    required
                    :aria-invalid="
                      touchedAnswers.has(index) && !!answerProblem(index)
                    "
                    :aria-describedby="
                      touchedAnswers.has(index) && answerProblem(index)
                        ? 'intake-answer-error-' + index
                        : undefined
                    "
                  >
                    <option value="">{{ t('inboxFields.choose') }}</option>
                    <option
                      v-if="
                        field.definition_id &&
                        !definitions.some(
                          (d) => d.id === field.definition_id && !d.archived_at,
                        )
                      "
                      :value="field.definition_id"
                      disabled
                    >
                      {{ t('inboxFields.unavailable') }}
                    </option>
                    <option
                      v-for="d in definitions.filter((d) => !d.archived_at)"
                      :key="d.id"
                      :value="d.id"
                    >
                      {{ d.label }} · {{ t('inboxFields.scope.' + d.scope) }} ·
                      {{ t('inboxFields.kind.' + d.kind) }}
                    </option>
                  </select></label
                >
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label class="inbox-check"
                  ><input v-model="field.required" type="checkbox" />{{
                    t('inboxIntake.answerRequired')
                  }}</label
                ><Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  :aria-label="
                    t('inboxIntake.removeAnswer', { number: index + 1 })
                  "
                  @click="removeAnswer(index)"
                  ><Trash2 class="mr-2 h-4 w-4" aria-hidden="true" />{{
                    t('common.remove')
                  }}</Button
                >
              </div>
              <p
                v-if="touchedAnswers.has(index) && answerProblem(index)"
                :id="'intake-answer-error-' + index"
                class="intake-field-error"
                role="alert"
              >
                {{ answerProblem(index) }}
              </p>
            </div>
            <Button
              id="intake-add-answer"
              type="button"
              variant="outline"
              class="intake-add-answer"
              :disabled="form.fields.length >= 20"
              @click="addAnswer"
              ><Plus class="mr-2 h-4 w-4" aria-hidden="true" />{{
                t('inboxIntake.addAnswer')
              }}</Button
            >
            <div class="intake-mapping-status" role="status" aria-live="polite">
              <p v-if="!form.fields.length">
                {{ t('inboxIntake.mappingRequired') }}
              </p>
              <p v-else-if="form.fields.length === 20">
                {{ t('inboxIntake.mappingLimit') }}
              </p>
              <p class="inbox-caption">
                {{
                  t('inboxIntake.mappingCount', { count: form.fields.length })
                }}
              </p>
            </div>
            <p id="intake-validation-help" class="inbox-caption">
              {{ t('inboxIntake.mappingValidation') }}
            </p>
          </section>
          <section
            class="intake-availability"
            aria-labelledby="intake-availability-heading"
          >
            <h3 id="intake-availability-heading" class="inbox-section-heading">
              {{ t('inboxIntake.mappingAvailability') }}
            </h3>
            <label v-if="selected" class="inbox-check"
              ><input v-model="form.enabled" type="checkbox" />{{
                t('inboxIntake.enableMapping')
              }}</label
            >
            <p>
              {{
                t(
                  selected
                    ? 'inboxIntake.editEffect'
                    : 'inboxIntake.createdDisabled',
                )
              }}
            </p>
          </section>
          <footer class="inbox-form-footer">
            <Button
              type="submit"
              :disabled="!valid || conflict || failed || more"
              aria-describedby="intake-validation-help"
              >{{ t(busy ? 'common.saving' : 'common.save') }}</Button
            ><Button type="button" variant="outline" @click="close">{{
              t('common.cancel')
            }}</Button>
          </footer>
        </fieldset>
      </form>
    </template>
  </section>
</template>

<style scoped>
.intake-form,
.intake-editor-sections,
.intake-card,
.intake-editor-heading,
.intake-availability {
  display: grid;
  min-width: 0;
  gap: 1rem;
}
.intake-editor-sections {
  gap: 1.25rem;
}
.intake-editor-heading h2 {
  font-size: 1.25rem;
  line-height: 1.4;
  font-weight: 600;
}
.intake-editor-heading p,
.intake-card > p,
.intake-availability > p {
  max-width: 75ch;
}
.intake-card {
  padding: 1.25rem;
}
.intake-information {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
  border: 1px solid hsl(var(--primary) / 0.2);
}
.intake-information > svg {
  flex: 0 0 auto;
  width: 1.125rem;
  height: 1.125rem;
  margin-top: 0.125rem;
}
.intake-information > p {
  min-width: 0;
  overflow-wrap: anywhere;
}
.intake-answer-row {
  min-width: 0;
  display: grid;
  gap: 0.75rem;
  padding-block: 1rem;
  border-bottom: 1px solid hsl(var(--border));
}
.intake-mapping-status {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  padding: 0.875rem 1rem;
  border: 1px solid hsl(var(--border));
  border-radius: 0.5rem;
  background: hsl(var(--muted) / 0.5);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.intake-add-answer {
  justify-self: start;
}
.intake-availability {
  padding-block: 1rem;
  border-top: 1px solid hsl(var(--border));
  font-size: 0.875rem;
}
.intake-field-error {
  color: #991b1b;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
:global(.dark .inbox-intake .intake-field-error) {
  color: #fecaca;
}
@media (max-width: 639px) {
  .intake-card {
    padding: 1rem;
  }
  .intake-mapping-status {
    display: grid;
  }
  .intake-form .intake-add-answer,
  .intake-form .inbox-form-footer > button {
    width: 100%;
    min-height: 44px;
  }
  .intake-form .inbox-form-footer {
    flex-direction: column;
  }
  .intake-form input:not([type='checkbox']),
  .intake-form select,
  .intake-form textarea {
    font-size: 1rem;
    min-height: 44px;
  }
}
</style>
