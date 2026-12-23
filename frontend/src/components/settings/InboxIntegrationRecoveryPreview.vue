<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Info } from 'lucide-vue-next'
import InboxFieldScope from '@/components/shared/InboxFieldScope.vue'
import type { FieldValue } from '@/services/inbox'
import type { IntegrationRecoveryPreview } from '@/services/inboxIntegrations'

defineProps<{ preview: IntegrationRecoveryPreview }>()
const { t } = useI18n()
function value(input: FieldValue | undefined) {
  if (input === null || input === undefined)
    return t('inboxInvestigation.empty')
  if (typeof input === 'boolean') return t(input ? 'common.yes' : 'common.no')
  return typeof input === 'string' || typeof input === 'number'
    ? String(input)
    : t('inboxRecovery.unavailable')
}
</script>
<template>
  <div class="grid min-w-0 gap-4 text-sm">
    <div class="inbox-information flex items-start gap-2">
      <Info class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>
        <p class="font-medium">{{ t('inboxInvestigation.previewLabel') }}</p>
        <p>
          {{
            t(
              preview.manual_attestation
                ? 'inboxInvestigation.manualPreviewHelp'
                : preview.action === 'discard_outputs'
                  ? 'inboxInvestigation.discardHelp'
                  : 'inboxInvestigation.applyHelp',
            )
          }}
        </p>
      </div>
    </div>
    <p
      v-if="preview.manual_attestation && preview.fact_only"
      class="inbox-caption"
    >
      {{ t('inboxInvestigation.factOnly') }}
    </p>
    <dl
      v-if="
        preview.evidence_reference ||
        (preview.result_reference !== null &&
          preview.result_reference !== undefined)
      "
      class="inbox-integration-reference grid gap-3"
    >
      <div v-if="preview.evidence_reference">
        <dt class="inbox-caption">{{ t('inboxInvestigation.reference') }}</dt>
        <dd class="whitespace-pre-wrap break-all">
          {{ preview.evidence_reference }}
        </dd>
      </div>
      <div
        v-if="
          preview.result_reference !== null &&
          preview.result_reference !== undefined
        "
      >
        <dt class="inbox-caption">
          {{ t('inboxInvestigation.resultReference') }}
        </dt>
        <dd class="whitespace-pre-wrap break-all">
          {{ value(preview.result_reference) }}
        </dd>
      </div>
    </dl>
    <section
      v-if="preview.field_changes.length"
      class="min-w-0"
      :aria-label="t('inboxInvestigation.valuesHeading')"
    >
      <h4 class="mb-2 font-medium">
        {{ t('inboxInvestigation.valuesHeading') }}
      </h4>
      <div
        class="inbox-integration-values"
        role="region"
        tabindex="0"
        :aria-label="t('inboxInvestigation.valuesHeading')"
      >
        <table>
          <thead>
            <tr>
              <th>{{ t('inboxInvestigation.fieldLabel') }}</th>
              <th>{{ t('inboxInvestigation.scopeLabel') }}</th>
              <th>{{ t('inboxIntegrations.kind') }}</th>
              <th v-if="!preview.manual_attestation">
                {{ t('inboxInvestigation.currentValue') }}
              </th>
              <th>
                {{
                  t(
                    preview.manual_attestation
                      ? 'inboxInvestigation.investigatedValue'
                      : 'inboxInvestigation.proposedValue',
                  )
                }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="field in preview.field_changes" :key="field.id">
              <th scope="row">{{ field.label }}</th>
              <td>
                <InboxFieldScope
                  v-if="field.scope === 'case' || field.scope === 'contact'"
                  :scope="field.scope"
                /><span v-else>{{ t('inboxRecovery.unavailable') }}</span>
              </td>
              <td>{{ t('inboxFields.kind.' + field.kind) }}</td>
              <td v-if="!preview.manual_attestation">
                <div
                  class="max-h-40 overflow-auto whitespace-pre-wrap break-words"
                >
                  {{ value(field.current) }}
                </div>
              </td>
              <td>
                <div
                  class="max-h-40 overflow-auto whitespace-pre-wrap break-words"
                >
                  {{ value(field.proposed) }}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="inbox-caption mt-2">
        {{ t('inboxInvestigation.recordedScalars') }}
      </p>
    </section>
    <div class="inbox-integration-reference">
      <p class="font-medium">{{ t('inboxInvestigation.separateReview') }}</p>
      <p class="inbox-caption mt-1">
        {{ t('inboxInvestigation.remainingReview') }}
      </p>
    </div>
  </div>
</template>
