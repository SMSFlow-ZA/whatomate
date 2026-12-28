<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Info } from "@/lib/icons";
import type { InboxQueueDiscovery } from "@/services/inbox";
import {
  applyInboxDates,
  emptyInboxDates,
  inboxDateDraft,
  validateInboxDates,
} from "@/lib/inboxDiscovery";

const props = defineProps<{
  modelValue: InboxQueueDiscovery;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: InboxQueueDiscovery];
  close: [];
}>();
const { t } = useI18n();
const id = useId(),
  root = ref<HTMLElement>();
const initial = computed(() => inboxDateDraft(props.modelValue));
const draft = ref({ ...initial.value.draft }),
  exact = ref(initial.value.exact);
const errors = computed(() => validateInboxDates(draft.value));
const invalid = computed(() => Object.keys(errors.value).length > 0);
const zones = [
  "UTC",
  ...((
    Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf?.("timeZone") ?? ["Africa/Johannesburg"]),
];
function resetDraft() {
  draft.value = { ...initial.value.draft };
  exact.value = initial.value.exact;
}
watch(() => props.modelValue, resetDraft, { deep: true });
function cancel() {
  resetDraft();
  emit("close");
}
function replaceExact() {
  draft.value = emptyInboxDates(draft.value.timezone);
  exact.value = false;
  nextTick(() =>
    root.value?.querySelector<HTMLInputElement>("input[type=date]")?.focus(),
  );
}
function apply() {
  if (props.disabled) return;
  if (invalid.value) {
    nextTick(() =>
      root.value?.querySelector<HTMLElement>("[role=alert]")?.focus(),
    );
    return;
  }
  emit("update:modelValue", applyInboxDates(draft.value, props.modelValue));
  emit("close");
}
function reset() {
  if (props.disabled) return;
  emit("update:modelValue", {
    order: props.modelValue.order || "priority_waiting",
  });
  nextTick(() =>
    root.value?.querySelector<HTMLInputElement>("input[type=date]")?.focus(),
  );
}
</script>

<template>
  <section
    ref="root"
    class="inbox-date-ranges border-t border-border pt-4 [color-scheme:light] dark:[color-scheme:dark]"
    :aria-labelledby="id + '-title'"
  >
    <h3 :id="id + '-title'" class="mb-2 text-sm font-medium">
      {{ t("inboxDiscovery.dates") }}
    </h3>
    <p :id="id + '-help'" class="inbox-information inbox-date-guidance mb-3">
      <Info class="h-4 w-4 shrink-0" aria-hidden="true" /><span>{{
        t("inboxDiscovery.inclusiveHelp")
      }}</span>
    </p>
    <template v-if="exact">
      <p class="inbox-caption mb-2">{{ t("inboxDiscovery.exactHelp") }}</p>
      <dl class="mb-3 space-y-2 text-xs">
        <template
          v-for="key in [
            'opened_from',
            'opened_before',
            'activity_from',
            'activity_before',
          ] as const"
          :key="key"
        >
          <div v-if="modelValue[key]" class="break-words">
            <dt class="font-medium">{{ t("inboxDiscovery." + key) }}</dt>
            <dd>{{ modelValue[key] }} · {{ modelValue.timezone }}</dd>
          </div>
        </template>
      </dl>
      <button
        :disabled="disabled"
        @click="replaceExact"
        type="button"
        class="outline"
      >
        {{ t("inboxDiscovery.replaceDates") }}
      </button>
    </template>
    <form
      v-else
      class="grid gap-3"
      :aria-describedby="id + '-help'"
      @submit.prevent="apply"
    >
      <label class="inbox-label"
        >{{ t("inboxDiscovery.timezone")
        }}<input
          v-model="draft.timezone"
          :list="id + '-zones'"
          maxlength="128"
          :disabled="disabled"
          autocomplete="off"
          :aria-invalid="!!errors.timezone || undefined"
          :aria-describedby="
            errors.timezone ? id + '-timezone-error' : id + '-help'
          " /><datalist :id="id + '-zones'">
          <option v-for="zone in zones" :key="zone" :value="zone" /></datalist
      ></label>
      <p
        v-if="errors.timezone"
        :id="id + '-timezone-error'"
        role="alert"
        tabindex="-1"
        class="text-sm text-destructive"
      >
        {{ t("inboxDiscovery.error.timezone") }}
      </p>
      <fieldset
        v-for="group in ['opened', 'activity'] as const"
        :key="group"
        :disabled="disabled"
        class="inbox-date-group"
      >
        <legend class="mb-2 text-sm font-medium">
          {{ t("inboxDiscovery." + group) }}
        </legend>
        <p
          v-if="group === 'activity'"
          :id="id + '-activity-help'"
          class="inbox-caption mb-3"
        >
          {{ t("inboxDiscovery.activityHelp") }}
        </p>
        <div class="inbox-date-grid">
          <label class="inbox-label"
            >{{ t("inboxDiscovery.from")
            }}<input
              v-model="
                draft[group === 'opened' ? 'openedFrom' : 'activityFrom']
              "
              type="date"
              min="0001-01-01"
              max="9999-12-31"
              class="inbox-date-input"
              :aria-invalid="!!errors[group] || undefined"
              :aria-describedby="
                errors[group]
                  ? id + '-' + group + '-error'
                  : group === 'activity'
                    ? id + '-activity-help'
                    : id + '-help'
              "
              :aria-label="
                t('inboxDiscovery.' + group) + ' — ' + t('inboxDiscovery.from')
              "
          /></label>
          <label class="inbox-label"
            >{{ t("inboxDiscovery.through")
            }}<input
              v-model="
                draft[group === 'opened' ? 'openedThrough' : 'activityThrough']
              "
              type="date"
              min="0001-01-01"
              max="9999-12-30"
              class="inbox-date-input"
              :aria-invalid="!!errors[group] || undefined"
              :aria-describedby="
                errors[group]
                  ? id + '-' + group + '-error'
                  : group === 'activity'
                    ? id + '-activity-help'
                    : id + '-help'
              "
              :aria-label="
                t('inboxDiscovery.' + group) +
                ' — ' +
                t('inboxDiscovery.through')
              "
          /></label>
        </div>
        <p
          v-if="errors[group]"
          :id="id + '-' + group + '-error'"
          role="alert"
          tabindex="-1"
          class="mt-2 text-sm text-destructive"
        >
          {{ t("inboxDiscovery.error." + errors[group]) }}
        </p>
      </fieldset>
      <div class="inbox-date-actions grid grid-cols-2 gap-2">
        <button type="submit" :disabled="disabled || invalid" class="small">
          {{ t("inboxDiscovery.applyDates") }}</button
        ><button
          type="button"
          :disabled="disabled"
          :title="t('inboxDiscovery.cancelHelp')"
          :aria-describedby="id + '-cancel-help'"
          @click="cancel"
          class="outline small"
        >
          {{ t("common.cancel") }}
        </button>
      </div>
      <p :id="id + '-cancel-help'" class="inbox-caption">
        {{ t("inboxDiscovery.cancelHelp") }}
      </p>
    </form>
    <button
      v-if="
        modelValue.opened_from ||
        modelValue.opened_before ||
        modelValue.activity_from ||
        modelValue.activity_before
      "
      type="button"
      class="ghost small mt-2 w-full"
      :disabled="disabled"
      @click="reset"
    >
      {{ t("inboxDiscovery.clearDates") }}
    </button>
  </section>
</template>
