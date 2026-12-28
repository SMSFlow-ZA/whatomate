<script setup lang="ts">
import { useInboxLive } from "@/composables/useInboxLive";
import InboxLiveStatus from "@/components/shared/InboxLiveStatus.vue";
import { useId as useInboxPopoverId } from "vue";
import Modal from "@/components/oat/Modal.vue";
import { nextTick } from "vue";
import { inboxTextEntry } from "@/lib/inboxInteraction";
import { Check, History, RotateCcw, Info as HelpCircle } from "@/lib/icons";
import InboxIntakeSummary from "./InboxIntakeSummary.vue";
import InboxFieldPanel from "./InboxFieldPanel.vue";
import InboxResolutionDialog from "./InboxResolutionDialog.vue";
import InboxResponseTargets from "./InboxResponseTargets.vue";
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { useMediaQuery } from "@vueuse/core";
import InboxCaseControlFields from "./InboxCaseControlFields.vue";
import InboxCaseBadge from "./InboxCaseBadge.vue";
import InboxCaseTimeline from "./InboxCaseTimeline.vue";
import InboxSnoozeForm from "./InboxSnoozeForm.vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { toast } from "@/lib/toast";
import { isHttpError } from "@/lib/http";
import {
  inboxService,
  type CaseActivity,
  type CasePriority,
  type CaseStatus,
  type InboxCase,
} from "@/services/inbox";

const props = defineProps<{
  accountId: string;
  contactId: string;
  canWrite: boolean;
  summary?: InboxCase;
  history?: boolean;
}>();
defineOptions({ inheritAttrs: false });
const emit = defineEmits<{
  changed: [value: InboxCase];
  "needs-fields": [];
  details: [];
  "access-lost": [value: { accountId: string; contactId: string }];
  context: [
    value: {
      readOnly: boolean;
      caseId?: string;
      currentCaseId?: string;
      state?: "ready" | "loading" | "failed" | "historical";
    },
  ];
}>();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const current = ref<InboxCase | null>(null);
const activity = ref<CaseActivity[]>([]);
const readOnly = ref(false);
const currentCaseId = ref("");
const editable = computed(
  () => props.canWrite && !readOnly.value && !failed.value && ready.value,
);
const fieldPanel = ref<InstanceType<typeof InboxFieldPanel>>();
const activityCursor = ref("");
const olderBusy = ref(false),
  olderFailed = ref(false),
  activityGap = ref(false);
let olderLoaded = false,
  contextGeneration = 0;
function mergeActivity(incoming: CaseActivity[], existing: CaseActivity[]) {
  const unique = new Map(
    [...existing, ...incoming].map((item) => [item.id, item]),
  );
  return [...unique.values()].sort(
    (a, b) =>
      b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
  );
}
async function loadOlder() {
  if (olderBusy.value || !activityCursor.value) return;
  const generation = contextGeneration,
    cursor = activityCursor.value;
  olderBusy.value = true;
  olderFailed.value = false;
  try {
    const { data } = await inboxService.conversation(
      props.accountId,
      props.contactId,
      typeof route.query.case_id === "string" ? route.query.case_id : undefined,
      cursor,
    );
    if (generation !== contextGeneration) return;
    activity.value = mergeActivity(data.data.activity ?? [], activity.value);
    activityCursor.value = data.data.activity_next_cursor ?? "";
    olderLoaded = true;
  } catch {
    if (generation === contextGeneration) olderFailed.value = true;
  } finally {
    if (generation === contextGeneration) olderBusy.value = false;
  }
}
function reloadActivity() {
  olderLoaded = false;
  activityGap.value = false;
  void load();
}
defineExpose({
  requestLeave: (action: () => void) => {
    if (fieldPanel.value) fieldPanel.value.requestLeave(action);
    else action();
  },
});
const ready = ref(false);
const loading = ref(false);
const failed = ref(false);
const busy = ref(false);
const snoozing = ref(false);
const mobile = useMediaQuery("(max-width: 639px)");
const mobileControlsOpen = ref(false);
watch(mobileControlsOpen, (open) => {
  if (!open) snoozing.value = false;
});
const resolving = ref(false);
const snoozeUntil = ref("");
const snoozeOptions = computed(() => {
  if (current.value?.sla?.snooze_options?.length)
    return current.value.sla.snooze_options;
  const now = new Date(),
    tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [
    {
      key: "later",
      until: new Date(now.getTime() + 7200000).toISOString(),
      timezone,
    },
    { key: "tomorrow", until: tomorrow.toISOString(), timezone },
  ];
});

let sequence = 0;
let mutation = 0;
const resolutionAction = ref<HTMLButtonElement>();
let targetTimer: ReturnType<typeof setInterval> | undefined;
function refreshTargets() {
  if (
    !props.history &&
    document.visibilityState === "visible" &&
    !loading.value &&
    !busy.value &&
    !snoozing.value &&
    !resolving.value
  )
    void load(false, true);
}

const format = (value: string) =>
  new Intl.DateTimeFormat(locale.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

async function load(reset = false, background = false) {
  const request = ++sequence;
  loading.value = true;
  failed.value = false;
  if (reset) {
    contextGeneration++;
    mutation++;
    busy.value = false;
    olderBusy.value = false;
    olderFailed.value = false;
    olderLoaded = false;
    activityCursor.value = "";
    activityGap.value = false;
    current.value = null;
    activity.value = [];
    ready.value = false;
    snoozing.value = false;
    snoozeUntil.value = "";
    mobileControlsOpen.value = false;
    if (!props.history) emit("context", { readOnly: true, state: "loading" });
  }
  try {
    const { data } = await inboxService.conversation(
      props.accountId,
      props.contactId,
      typeof route.query.case_id === "string" ? route.query.case_id : undefined,
    );
    if (request !== sequence) return;
    if (
      background &&
      (busy.value ||
        snoozing.value ||
        resolving.value ||
        olderBusy.value ||
        fieldPanel.value?.hasDraft?.())
    )
      return false;
    const selected =
      typeof route.query.case_id === "string" ? route.query.case_id : undefined;
    if (selected && data.data.case?.id !== selected)
      throw new Error("Selected case does not match response");
    current.value = data.data.case;
    readOnly.value = !!data.data.read_only;
    currentCaseId.value = data.data.current_case_id ?? current.value?.id ?? "";
    if (!props.history)
      emit("context", {
        readOnly: readOnly.value,
        caseId: current.value?.id,
        currentCaseId: currentCaseId.value,
        state: readOnly.value ? "historical" : "ready",
      });
    const incoming = data.data.activity ?? [];
    if (!olderLoaded) {
      activity.value = incoming;
      activityCursor.value = data.data.activity_next_cursor ?? "";
    } else if (
      incoming.length &&
      activity.value.length &&
      !incoming.some((item) =>
        activity.value.some((existing) => existing.id === item.id),
      ) &&
      data.data.activity_has_more
    ) {
      activityGap.value = true;
    } else activity.value = mergeActivity(incoming, activity.value);
    ready.value = true;
  } catch (error) {
    if (request === sequence) {
      if (
        isHttpError(error) &&
        [401, 403, 404].includes(error.response?.status ?? 0)
      ) {
        clearPrivateCase();
        return;
      }
      failed.value = true;
      if (!props.history) emit("context", { readOnly: true, state: "failed" });
    }
  } finally {
    if (request === sequence) loading.value = false;
  }
}

watch(
  () => [props.accountId, props.contactId, route.query.case_id],
  () => {
    void load(true);
  },
  { immediate: true },
);
watch(
  () => [props.summary?.id, props.summary?.version],
  () => {
    if (
      props.summary?.version !== current.value?.version ||
      props.summary?.id !== current.value?.id
    )
      void load(false, true);
  },
);

function chooseSnooze(until: string) {
  const date = new Date(until);
  const pad = (value: number) => String(value).padStart(2, "0");
  snoozeUntil.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
async function update(input: {
  status?: CaseStatus;
  priority?: CasePriority;
  snoozed_until?: string;
}) {
  if (!editable.value) return;
  if (input.status === "resolved") {
    resolving.value = true;
    return;
  }
  const operation = ++mutation;
  sequence++;
  const accountId = props.accountId;
  const contactId = props.contactId;
  const startingNewCase =
    current.value?.status === "resolved" && input.status === "open";
  const previousCaseId = current.value?.id;
  busy.value = true;
  try {
    const { data } = await inboxService.update(accountId, contactId, {
      case_id: current.value?.id,
      version: current.value?.version,
      ...input,
    });
    if (
      operation !== mutation ||
      props.accountId !== accountId ||
      props.contactId !== contactId
    )
      return;
    emit("changed", data.data.case);
    current.value = data.data.case;
    snoozing.value = false;
    mobileControlsOpen.value = false;
    if (
      startingNewCase &&
      route.query.case_id === previousCaseId &&
      data.data.case.id !== previousCaseId
    ) {
      await router.replace({
        query: { ...route.query, case_id: data.data.case.id },
      });
      return;
    }
    await load();
  } catch (error) {
    if (
      operation !== mutation ||
      props.accountId !== accountId ||
      props.contactId !== contactId
    )
      return;
    if (isHttpError(error) && error.response?.status === 409) {
      toast.error(t("inboxWorkflow.conflict"));
      await load();
    } else if (isHttpError(error) && error.response?.status === 422) {
      toast.error(t("inboxFields.missing"));
      emit("needs-fields");
    } else {
      toast.error(t("inboxWorkflow.updateError"));
    }
  } finally {
    if (operation === mutation) busy.value = false;
  }
}

function selectStatus(status: CaseStatus) {
  if (status === "snoozed") {
    snoozing.value = true;
    if (mobile.value) mobileControlsOpen.value = true;
    return;
  }
  void update({ status });
}
function openMobileDetails() {
  mobileControlsOpen.value = false;
  emit("details");
}

function selectPriority(priority: CasePriority) {
  void update({ priority });
}

function saveSnooze() {
  const deadline = new Date(snoozeUntil.value);
  if (Number.isNaN(deadline.valueOf()) || deadline.valueOf() <= Date.now()) {
    toast.error(t("inboxWorkflow.futureTime"));
    return;
  }
  void update({ status: "snoozed", snoozed_until: deadline.toISOString() });
}
function shortcut(event: KeyboardEvent) {
  if (
    props.history ||
    !editable.value ||
    busy.value ||
    loading.value ||
    event.repeat ||
    event.isComposing ||
    !event.ctrlKey ||
    !event.altKey
  )
    return;
  if (
    inboxTextEntry(event) ||
    document.querySelector(
      'dialog[open], [role="dialog"][data-state="open"], [role="listbox"]',
    )
  )
    return;
  const actions: Record<string, CaseStatus> = {
    p: "pending",
    w: "waiting_customer",
    s: "snoozed",
    o: "open",
    Enter: current.value?.status === "resolved" ? "open" : "resolved",
  };
  const status = actions[event.key];
  if (
    !status ||
    (!current.value && status !== "open") ||
    (current.value?.status === "resolved" && status !== "open")
  )
    return;
  event.preventDefault();
  if (status === "snoozed") {
    snoozing.value = true;
    if (mobile.value) mobileControlsOpen.value = true;
  } else void update({ status });
}
onMounted(() => {
  window.addEventListener("keydown", shortcut);
  document.addEventListener("visibilitychange", refreshTargets);
  targetTimer = setInterval(refreshTargets, 30000);
});
onUnmounted(() => {
  sequence++;
  mutation++;
  contextGeneration++;
  window.removeEventListener("keydown", shortcut);
  document.removeEventListener("visibilitychange", refreshTargets);
  clearInterval(targetTimer);
});
watch(resolving, (open, previous) => {
  if (previous && !open) void load();
});
async function resolvedCase(value: InboxCase) {
  emit("changed", value);
  await load();
  await nextTick();
  resolutionAction.value?.focus();
}
function clearPrivateCase() {
  sequence++;
  mutation++;
  contextGeneration++;
  current.value = null;
  activity.value = [];
  activityCursor.value = "";
  currentCaseId.value = "";
  ready.value = false;
  loading.value = false;
  failed.value = true;
  readOnly.value = true;
  snoozing.value = resolving.value = false;
  if (!props.history) emit("context", { readOnly: true, state: "failed" });
}

const inboxPopover1 = useInboxPopoverId();
const live = useInboxLive(
  () =>
    typeof route.query.case_id === "string"
      ? { kind: "case", case_id: route.query.case_id }
      : {
          kind: "conversation",
          account_id: props.accountId,
          contact_id: props.contactId,
        },
  {
    context: () =>
      JSON.stringify([props.accountId, props.contactId, route.query.case_id]),
    blocked: () =>
      loading.value ||
      busy.value ||
      snoozing.value ||
      resolving.value ||
      olderBusy.value ||
      !!fieldPanel.value?.hasDraft?.(),
    refresh: () => load(false, true),
    denied: () => {
      clearPrivateCase();
      emit("access-lost", {
        accountId: props.accountId,
        contactId: props.contactId,
      });
    },
    clear: clearPrivateCase,
  },
);
</script>

<template>
  <div v-if="failed" role="alert" class="inbox-ui inbox-notice">
    <div>
      <strong>{{ t("inboxRefinement.caseLoadTitle") }}</strong>
      <p class="inbox-caption mt-1">{{ t("inboxRefinement.caseLoadHelp") }}</p>
    </div>
    <button type="button" @click="load()" class="outline small">
      {{ t("common.retry") }}
    </button>
  </div>
  <p v-else-if="loading && !ready" role="status" class="inbox-caption">
    {{ t("common.loading") }}
  </p>
  <section
    v-if="ready"
    v-bind="$attrs"
    class="inbox-ui"
    :class="history ? 'inbox-case-details' : 'inbox-case-toolbar'"
    :aria-label="t('inboxWorkflow.title')"
  >
    <div
      v-if="readOnly && !history && current"
      class="inbox-notice mb-3"
      role="status"
    >
      <div class="min-w-0">
        <strong>{{
          t("inboxFollowup.historical", { id: current.id.slice(0, 8) })
        }}</strong>
        <p class="inbox-caption mt-1">
          {{ t("inboxFollowup.historyReadOnly") }}
        </p>
        <p v-if="current.opened_at" class="inbox-caption mt-1">
          {{ t("inboxFollowup.opened") }} {{ format(current.opened_at)
          }}<span v-if="current.resolved_at">
            · {{ t("inboxFollowup.closed") }}
            {{ format(current.resolved_at) }}</span
          >
        </p>
        <RouterLink
          :to="{ query: { ...route.query, case_id: currentCaseId } }"
          class="mt-2 inline-flex min-h-9 items-center underline"
          >{{ t("inboxFollowup.returnCurrent") }}</RouterLink
        >
      </div>
    </div>
    <InboxLiveStatus
      :state="live.state.value"
      :pending="live.pending.value"
      compact
    />
    <template v-if="history">
      <details class="inbox-history">
        <summary>
          <History class="h-4 w-4" aria-hidden="true" />{{
            t("inboxWorkflow.activity")
          }}
        </summary>
        <InboxCaseTimeline
          v-if="activity.length"
          :activity="activity"
          :current-case-id="currentCaseId"
        />
        <p v-else class="inbox-caption py-3">
          {{ t("inboxUX.caseHistoryEmpty") }}
        </p>
      </details>
      <p v-if="activityGap" class="inbox-notice mt-3" role="status">
        {{ t("inboxFollowup.newActivity") }}
        <button @click="reloadActivity" type="button" class="outline small">
          {{ t("common.refresh") }}
        </button>
      </p>
      <p v-if="olderFailed" role="alert" class="inbox-notice mt-3">
        {{ t("inboxFollowup.olderError") }}
      </p>
      <button
        v-if="activityCursor || olderFailed"
        type="button"
        class="outline small my-3"
        :disabled="olderBusy"
        @click="loadOlder"
      >
        {{
          t(
            olderBusy
              ? "common.loading"
              : olderFailed
                ? "common.retry"
                : "inboxFollowup.loadOlder",
          )
        }}
      </button>

      <InboxIntakeSummary
        v-if="current"
        :account="accountId"
        :contact="contactId"
        :case-id="current.id"
      />
      <InboxFieldPanel
        ref="fieldPanel"
        v-if="current"
        :contact="contactId"
        :account="accountId"
        :case-id="current.id"
        :can-write="editable"
      />
    </template>
    <template v-else-if="current">
      <div class="inbox-case-controls">
        <template v-if="editable">
          <InboxCaseControlFields
            v-if="!mobile"
            :status="current.status"
            :priority="current.priority"
            :disabled="busy"
            @status="selectStatus"
            @priority="selectPriority"
          />
          <button
            v-else
            type="button"
            class="ghost outline"
            :disabled="busy"
            :aria-label="t('inboxRefinement.caseControls')"
            @click="mobileControlsOpen = true"
          >
            <InboxCaseBadge :status="current.status" /><InboxCaseBadge
              v-if="current.status !== 'resolved'"
              :priority="current.priority"
            />
          </button>
          <Modal
            :open="snoozing || mobileControlsOpen"
            :prevent-close="busy"
            @update:open="
              (value) => {
                if (!value) {
                  snoozing = false;
                  mobileControlsOpen = false;
                }
              }
            "
            :title="
              t(
                snoozing
                  ? 'inboxRefinement.snoozeCase'
                  : 'inboxRefinement.caseControls',
              )
            "
            class="inbox-ui"
            size="small"
          >
            <InboxSnoozeForm
              v-if="snoozing"
              v-model="snoozeUntil"
              :options="snoozeOptions"
              :disabled="busy"
              @suggestion="chooseSnooze"
              @submit="saveSnooze"
              @cancel="
                snoozing = false;
                mobileControlsOpen = false;
              "
            />
            <div v-else class="inbox-grid">
              <InboxCaseControlFields
                :status="current.status"
                :priority="current.priority"
                :disabled="busy"
                @status="selectStatus"
                @priority="selectPriority"
              /><button
                type="button"
                class="ghost outline"
                @click="openMobileDetails"
              >
                {{ t("inboxFollowup.caseDetails") }}
              </button>
            </div>
          </Modal>
        </template>
        <InboxCaseBadge v-else :status="current.status" />
        <button
          v-if="editable"
          ref="resolutionAction"
          type="button"
          class="small ml-auto"
          aria-keyshortcuts="Control+Alt+Enter"
          :class="{ outline: current.status === 'resolved' }"
          :disabled="busy"
          @click="
            update({
              status: current.status === 'resolved' ? 'open' : 'resolved',
            })
          "
        >
          <RotateCcw
            v-if="current.status === 'resolved'"
            class="mr-1.5 h-3.5 w-3.5"
            aria-hidden="true"
          /><Check v-else class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{{
            t(
              current.status === "resolved"
                ? "inboxRefinement.startNewCase"
                : "inboxQueue.resolve",
            )
          }}
        </button>
      </div>
      <p
        v-if="current.status === 'resolved' && !readOnly"
        class="inbox-caption mt-2"
      >
        {{ t("inboxRefinement.resolvedHelp") }}
      </p>
      <InboxResponseTargets
        v-if="!readOnly && current.sla && current.status !== 'resolved'"
        :sla="current.sla"
        :case-id="current.id"
        :waiting="current.status === 'waiting_customer'"
      />
      <div class="inbox-case-secondary" v-if="!mobile">
        <button type="button" @click="emit('details')" class="ghost small">
          <History class="mr-1.5 h-4 w-4" aria-hidden="true" />{{
            t("inboxFollowup.caseDetails")
          }}
        </button>
        <ot-dropdown
          ><button
            type="button"
            :aria-label="t('inboxQuality.statusHelpTitle')"
            :popovertarget="inboxPopover1"
            class="ghost icon"
          >
            <HelpCircle class="h-4 w-4" aria-hidden="true" />
          </button>
          <div
            class="inbox-ui max-h-[75dvh] w-80 max-w-[calc(100vw-2rem)] overflow-auto"
            :id="inboxPopover1"
            popover
          >
            <h3 class="font-medium">
              {{ t("inboxQuality.statusHelpTitle") }}
            </h3>
            <dl class="inbox-caption grid gap-2 py-2">
              <template
                v-for="state in ['pending', 'waiting_customer', 'snoozed']"
                :key="state"
                ><dt class="font-medium">
                  {{ t("inboxWorkflow.status." + state) }}
                </dt>
                <dd>{{ t("inboxQuality.statusHelp." + state) }}</dd></template
              >
            </dl>
            <p class="inbox-caption py-2">{{ t("inboxQuality.shortcuts") }}</p>
          </div></ot-dropdown
        >
      </div>
      <time
        v-if="current.snoozed_until"
        class="inbox-caption mt-2 block"
        :datetime="current.snoozed_until"
        >{{ t("inboxWorkflow.snoozeUntil") }}
        {{ format(current.snoozed_until) }}</time
      >
    </template>
    <button
      v-else-if="editable"
      :disabled="busy"
      @click="update({ status: 'open' })"
      type="button"
      class="outline small"
    >
      {{ t("inboxWorkflow.startCase") }}
    </button>
    <InboxResolutionDialog
      v-if="!history"
      v-model="resolving"
      :account="accountId"
      :contact="contactId"
      @resolved="resolvedCase($event)"
    />
  </section>
</template>
