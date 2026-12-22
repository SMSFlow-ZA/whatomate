<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { CheckCircle2, AlertCircle, Info } from 'lucide-vue-next'
import type { InboxAction, InboxWorkflowPreview } from '@/services/inbox'
import InboxIntegrationIntent from './InboxIntegrationIntent.vue'
const props = defineProps<{
  purpose?: 'workflow' | 'reply' | 'sequence'
  startIndex?: number
  sendWillBeSkipped?: boolean
  sendingHeld?: boolean
  preview: InboxWorkflowPreview
  teams?: { id: string; name: string }[]
  users?: { id: string; full_name: string }[]
}>()
const { t, te } = useI18n()
function actionReason(index: number) {
  const outcome = props.preview.action_outcomes?.[index]
  if (!outcome) return ''
  if (
    outcome.type !== 'integration' &&
    outcome.reason !== 'prior_integration_result_requires_review'
  )
    return t('inboxQuality.preflight.' + outcome.reason)
  const key = 'inboxIntegrations.reason.' + outcome.reason
  return te?.(key) ? t(key) : t('inboxIntegrations.reviewUnavailable')
}
function actionValue(action: InboxAction, index: number) {
  if (
    ['assign', 'assign_team'].includes(action.type) &&
    props.preview.action_outcomes?.[index]?.detail
  )
    return props.preview.action_outcomes[index]!.detail
  if (action.type === 'assign')
    return (
      props.users?.find((u) => u.id === action.value)?.full_name ??
      t('inboxUX.agentUnavailable')
    )
  if (action.type === 'assign_team')
    return (
      props.teams?.find((team) => team.id === action.value)?.name ??
      t('inboxQuality.teamUnavailable')
    )
  if (action.type === 'snooze')
    return t('inboxQuality.snoozeDuration', {
      minutes: action.duration_minutes,
    })
  if (action.type === 'priority' || action.type === 'status')
    return t('inboxWorkflow.' + action.type + '.' + action.value)
  return action.value
}
</script>
<template>
  <div class="inbox-ui grid gap-4">
    <template v-if="purpose !== 'reply'">
      <p
        v-if="purpose !== 'sequence'"
        class="flex items-center gap-2 text-sm font-medium"
      >
        <CheckCircle2
          v-if="preview.matches"
          class="h-4 w-4"
          aria-hidden="true"
        /><AlertCircle v-else class="h-4 w-4" aria-hidden="true" />{{
          t(preview.matches ? 'inboxRules.matches' : 'inboxRules.noMatch')
        }}
      </p>
      <p v-if="purpose !== 'sequence'" class="inbox-caption">
        {{ t('inboxQuality.preflightHelp') }}
      </p>
      <p
        v-if="purpose !== 'sequence' && preview.actions_eligible !== undefined"
        class="inbox-target-badge justify-self-start"
        :data-state="
          preview.matches &&
          preview.actions_eligible &&
          !preview.send_unavailable &&
          !(sendingHeld && preview.reply)
            ? 'met'
            : 'at_risk'
        "
      >
        {{
          t(
            preview.matches &&
              preview.actions_eligible &&
              !preview.send_unavailable &&
              !(sendingHeld && preview.reply)
              ? 'inboxPresentation.predictedReady'
              : 'inboxPresentation.predictedBlocked',
          )
        }}
      </p>
      <ul
        v-if="purpose !== 'sequence' && preview.condition_outcomes?.length"
        class="grid gap-2 text-sm"
      >
        <li
          v-for="(condition, index) in preview.condition_outcomes"
          :key="index"
        >
          <span class="font-medium">{{
            condition.label ||
            t('inboxQuality.conditionName.' + condition.field)
          }}</span>
          ·
          {{
            t(
              condition.matched
                ? 'inboxQuality.conditionMet'
                : 'inboxQuality.conditionNotMet',
            )
          }}
          <span class="inbox-caption"
            >({{
              t(
                'inboxQuality.match' +
                  (condition.group === 'any' ? 'Any' : 'All'),
              )
            }})</span
          >
        </li>
      </ul>
      <ol class="inbox-list" :start="(startIndex || 0) + 1">
        <li
          v-for="(action, index) in preview.actions"
          :key="index"
          class="flex gap-3 py-2"
        >
          <span class="sr-only"
            >{{
              t('inboxIntegrationHistory.actionNumber', {
                number: (startIndex || 0) + index + 1,
              })
            }}:
          </span>
          <span class="inbox-action-number" aria-hidden="true">{{
            (startIndex || 0) + index + 1
          }}</span>
          <div class="min-w-0">
            <p class="text-sm font-medium">
              {{ t('inboxRules.action.' + action.type) }}
            </p>
            <p v-if="action.type === 'note'" class="inbox-caption mt-1">
              {{ t('inboxPresentation.internalNote') }}
            </p>
            <p
              v-if="
                !['send_text', 'send_template', 'integration'].includes(
                  action.type,
                )
              "
              class="inbox-caption mt-1 whitespace-pre-wrap break-words"
            >
              {{ actionValue(action, index) }}
            </p>
            <InboxIntegrationIntent
              v-if="
                action.type === 'integration' && preview.integrations?.[index]
              "
              :intent="preview.integrations[index]!"
            />
            <p
              v-if="preview.action_outcomes?.[index]"
              class="inbox-caption mt-1"
              :class="{
                'text-destructive':
                  preview.action_outcomes[index]!.status === 'blocked',
              }"
            >
              {{ actionReason(index) }}
            </p>
          </div>
        </li>
      </ol>
    </template>
    <p
      v-if="preview.send_unavailable && !sendWillBeSkipped"
      role="alert"
      class="inbox-notice"
    >
      {{
        t(
          'inboxQuality.sendReason.' +
            (preview.send_unavailable_reason || 'unavailable'),
        )
      }}
    </p>
    <ul
      v-if="preview.reply?.missing_variables?.length"
      class="grid gap-1 text-sm"
      aria-live="polite"
    >
      <li
        v-for="variable in preview.reply.missing_variables"
        :key="variable.key"
        class="break-words"
      >
        {{ t('inboxPersonalisation.missing', { key: variable.key }) }}
        {{ t('inboxPersonalisation.reason.' + variable.reason) }}
      </li>
    </ul>
    <div class="border-t border-border pt-4 text-sm">
      <p
        v-if="preview.reply?.deferred_variables?.length"
        role="status"
        class="inbox-notice"
      >
        {{ t('inboxIntegrations.deferredReply') }}
        {{ preview.reply.deferred_variables.join(', ') }}
      </p>
      <dl class="inbox-reply-recipient">
        <div>
          <dt>
            {{
              t(
                preview.reply
                  ? 'inboxRules.recipient'
                  : 'inboxPresentation.selectedCase',
              )
            }}
          </dt>
          <dd class="font-medium">{{ preview.recipient.name }}</dd>
        </div>
        <div>
          <dt>{{ t('inboxPersonalisation.phone') }}</dt>
          <dd>{{ preview.recipient.phone }}</dd>
        </div>
        <div>
          <dt>{{ t('inboxPersonalisation.account') }}</dt>
          <dd>{{ preview.account }}</dd>
        </div>
      </dl>
      <p v-if="preview.case_id" class="inbox-caption break-words">
        {{ t('inboxPresentation.caseReference') }}: {{ preview.case_id }}
      </p>
      <p v-if="preview.reply?.template_key" class="inbox-caption mt-2">
        {{ preview.reply.template || preview.reply.template_key }} ({{
          preview.reply.language
        }})
      </p>
      <div v-if="preview.reply?.canned_name" class="mt-3">
        <p class="inbox-caption">{{ t('inboxPersonalisation.savedReply') }}</p>
        <p class="text-sm break-words">{{ preview.reply.canned_name }}</p>
      </div>
      <p
        v-if="purpose === 'reply' && preview.reply"
        class="inbox-section-heading mt-4 mb-2"
      >
        {{ t('inboxPersonalisation.messagePreview') }}
      </p>
      <div
        v-if="preview.reply"
        class="mt-3 grid gap-1 rounded-lg p-3"
        :class="purpose === 'reply' ? 'inbox-reply-bubble' : 'bg-muted/60'"
      >
        <p
          v-if="preview.reply.header"
          class="whitespace-pre-wrap break-words font-medium"
        >
          {{ preview.reply.header }}
        </p>
        <p class="whitespace-pre-wrap break-words">{{ preview.reply.text }}</p>
        <p
          v-if="preview.reply.footer"
          class="inbox-caption whitespace-pre-wrap"
        >
          {{ preview.reply.footer }}
        </p>
      </div>
      <div v-if="preview.reply?.interactive" class="mt-2 grid gap-2 text-sm">
        <p class="inbox-caption">
          {{ t('inboxPersonalisation.buttonPreview') }}
        </p>
        <ul v-if="preview.reply.interactive.buttons?.length" class="grid gap-1">
          <li
            v-for="button in preview.reply.interactive.buttons"
            :key="button.id"
            class="rounded-md border border-border px-3 py-2 break-words"
          >
            {{ button.title }}
          </li>
        </ul>
        <p
          v-if="
            preview.reply.interactive.button_text ||
            preview.reply.interactive.display_text
          "
          class="rounded-md border border-border px-3 py-2 break-words"
        >
          {{
            preview.reply.interactive.button_text ||
            preview.reply.interactive.display_text
          }}
        </p>
        <p v-if="preview.reply.interactive.url" class="inbox-caption break-all">
          {{ preview.reply.interactive.url }}
        </p>
        <p
          v-if="preview.reply.interactive.type === 'flow'"
          class="inbox-caption"
        >
          {{ t('inboxPersonalisation.flowPreview') }}
        </p>
        <p
          v-if="preview.reply.interactive.type === 'voice_call'"
          class="inbox-caption"
        >
          {{
            t('inboxPersonalisation.callPreview', {
              minutes: preview.reply.interactive.ttl_minutes || 15,
            })
          }}
        </p>
      </div>
      <div
        v-if="purpose === 'reply'"
        class="inbox-personalisation-notice mt-4"
        role="note"
      >
        <Info class="h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <p class="font-medium">{{ t('inboxPersonalisation.previewOnly') }}</p>
          <p>{{ t('inboxPersonalisation.previewOnlyHelp') }}</p>
        </div>
      </div>
    </div>
  </div>
</template>
