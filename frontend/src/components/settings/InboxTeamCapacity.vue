<script setup lang="ts">
import { useInboxLive } from "@/composables/useInboxLive";
import InboxRefreshStatus from "@/components/shared/InboxRefreshStatus.vue";
import InboxAvailabilityBadge from "@/components/shared/InboxAvailabilityBadge.vue";
import { isInboxAccessFailure } from "@/lib/inboxAccess";
import { Users as UsersRound } from "@/lib/icons";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { toast } from "@/lib/toast";
import { accountsService } from "@/services/api";
import InboxRoutingPolicies from "./InboxRoutingPolicies.vue";
import InboxAssignmentRate from "@/components/chat/InboxAssignmentRate.vue";
import InboxCapacityPresets from "./InboxCapacityPresets.vue";
import { useInboxDraftGuard } from "@/composables/useInboxDraftGuard";
import UnsavedChangesDialog from "@/components/shared/UnsavedChangesDialog.vue";
import { inboxService, type InboxCapacity } from "@/services/inbox";

const props = defineProps<{
  team: string;
  teamName?: string;
  account?: string;
  canWrite?: boolean;
}>();
const { t } = useI18n();
const routingEditor = ref<InstanceType<typeof InboxRoutingPolicies>>();
const presetEditor = ref<InstanceType<typeof InboxCapacityPresets>>();
const account = ref(props.account ?? "");
const accounts = ref<{ id: string; name: string }[]>([]);
const rows = ref<InboxCapacity[]>([]);
const busy = ref("");
const loadFailed = ref(false);
const loading = ref(false);
const enabled = ref(false);
const settingsFailed = ref(false);
const accountsFailed = ref(false);
const lastUpdated = ref("");
const originalLimits = new Map<string, number>();
const saveErrors = ref<Record<string, string>>({});
function invalidLimit(value: number) {
  return !Number.isInteger(value) || value < 0 || value > 10000;
}
function limitChanged(row: InboxCapacity) {
  return (
    originalLimits.has(row.agent_id) &&
    row.max_active !== originalLimits.get(row.agent_id)
  );
}
const unsavedLimits = computed(
  () =>
    !!props.canWrite &&
    rows.value.some(
      (row) =>
        row.max_active !== (originalLimits.get(row.agent_id) ?? row.max_active),
    ),
);
let timer: ReturnType<typeof setInterval> | undefined;
let sequence = 0;
let saveSequence = 0;
const { discardOpen, confirmDiscard, cancelDiscard, requestDiscard } =
  useInboxDraftGuard(() => unsavedLimits.value);
function selectAccount(event: Event) {
  const control = event.target as HTMLSelectElement;
  const value = control.value;
  control.value = account.value;
  const change = () =>
    requestDiscard(() => {
      account.value = value;
    });
  const routingChange = () =>
    routingEditor.value ? routingEditor.value.confirmLeave(change) : change();
  if (presetEditor.value) presetEditor.value.confirmLeave(routingChange);
  else routingChange();
}

async function load() {
  const now = ++sequence;
  loadFailed.value = false;
  if (!account.value || !props.team) return;
  loading.value = true;
  try {
    const { data } = await inboxService.teamCapacity(props.team, account.value);
    if (now === sequence) {
      const drafts = new Map(
        rows.value
          .filter(
            (row) =>
              originalLimits.has(row.agent_id) &&
              row.max_active !== originalLimits.get(row.agent_id),
          )
          .map((row) => [row.agent_id, row.max_active]),
      );
      rows.value = data.data.agents.map((row) => {
        originalLimits.set(row.agent_id, row.max_active);
        return {
          ...row,
          max_active: drafts.get(row.agent_id) ?? row.max_active,
        };
      });
      lastUpdated.value = new Date().toLocaleTimeString();
    }
  } catch (error) {
    if (now === sequence) {
      loadFailed.value = true;
      if (isInboxAccessFailure(error)) clearPrivateCapacity();
    }
  } finally {
    if (now === sequence) loading.value = false;
  }
}
async function save(row: InboxCapacity) {
  if (
    !props.canWrite ||
    busy.value ||
    loadFailed.value ||
    invalidLimit(row.max_active)
  )
    return;
  const action = ++saveSequence,
    selectedTeam = props.team,
    selectedAccount = account.value;
  const current = () =>
    action === saveSequence &&
    selectedTeam === props.team &&
    selectedAccount === account.value;
  busy.value = row.agent_id;
  delete saveErrors.value[row.agent_id];
  try {
    await inboxService.setTeamCapacity(
      selectedTeam,
      selectedAccount,
      row.agent_id,
      row.max_active,
    );
    if (!current()) return;
    toast.success(t("settings.saved"));
    originalLimits.delete(row.agent_id);
    await load();
  } catch (error) {
    if (!current()) return;
    if (isInboxAccessFailure(error)) clearPrivateCapacity();
    else saveErrors.value[row.agent_id] = t("inboxCapacity.saveError");
    toast.error(t("inboxCapacity.saveError"));
  } finally {
    if (current()) busy.value = "";
  }
}
watch(
  () => props.account,
  (value) => {
    if (value !== undefined) account.value = value;
  },
);
watch([account, () => props.team], () => {
  saveSequence++;
  busy.value = "";
  rows.value = [];
  originalLimits.clear();
  saveErrors.value = {};
  void load();
});
async function initialize() {
  settingsFailed.value = false;
  accountsFailed.value = false;
  try {
    enabled.value = (await inboxService.settings()).data.data.enabled;
  } catch {
    settingsFailed.value = true;
    return;
  }
  if (!enabled.value) return;
  if (props.account === undefined) {
    try {
      accounts.value = (await accountsService.list()).data.data?.accounts ?? [];
      if (!account.value && accounts.value.length === 1)
        account.value = accounts.value[0].id;
    } catch {
      accountsFailed.value = true;
      return;
    }
  }
  await load();
}
function refreshVisible() {
  if (
    document.visibilityState === "visible" &&
    !busy.value &&
    !loading.value &&
    !settingsFailed.value &&
    !accountsFailed.value &&
    enabled.value
  )
    void load();
}
onMounted(() => {
  void initialize();
  timer = setInterval(refreshVisible, 30000);
  document.addEventListener("visibilitychange", refreshVisible);
});
onUnmounted(() => {
  sequence++;
  saveSequence++;
  clearInterval(timer);
  document.removeEventListener("visibilitychange", refreshVisible);
});
function presetApplied() {
  rows.value = [];
  originalLimits.clear();
  void load();
}
function clearPrivateCapacity() {
  sequence++;
  saveSequence++;
  rows.value = [];
  originalLimits.clear();
  lastUpdated.value = "";
  saveErrors.value = {};
  loading.value = false;
  busy.value = "";
  enabled.value = false;
  settingsFailed.value = true;
  cancelDiscard();
}
const live = useInboxLive(
  () =>
    account.value && props.team
      ? { kind: "capacity", account_id: account.value, team_id: props.team }
      : null,
  {
    active: () => enabled.value,
    context: () => JSON.stringify([props.team, account.value]),
    blocked: () =>
      loading.value || !!busy.value || unsavedLimits.value || discardOpen.value,
    refresh: load,
    clear: () => {
      sequence++;
      rows.value = [];
      originalLimits.clear();
      lastUpdated.value = "";
      loading.value = false;
      busy.value = "";
      cancelDiscard();
    },
    denied: clearPrivateCapacity,
  },
);
</script>
<template>
  <UnsavedChangesDialog
    :open="discardOpen"
    @leave="confirmDiscard"
    @stay="cancelDiscard"
  />
  <div
    v-if="settingsFailed || accountsFailed"
    role="alert"
    class="inbox-ui inbox-notice"
  >
    {{
      t(
        settingsFailed
          ? "inboxQuality.settingsLoadError"
          : "inboxQuality.accountLoadError",
      )
    }}
    <button @click="initialize" type="button" class="outline small">
      {{ t("common.retry") }}
    </button>
  </div>
  <section
    v-if="enabled"
    class="inbox-ui inbox-panel"
    :aria-label="t('inboxCapacity.title')"
  >
    <div class="inbox-subsection">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="inbox-section-heading">{{ t("inboxCapacity.title") }}</h3>
        <InboxRefreshStatus
          :state="live.state.value"
          :pending="live.pending.value"
          :updated="lastUpdated"
          :failed="loadFailed"
          :busy="loading || !!busy"
          :disabled="!account"
          @refresh="load"
        />
      </div>
      <p class="inbox-caption mt-1">{{ t("inboxUX.capacityDescription") }}</p>
      <p class="inbox-information mt-4">{{ t("inboxReview.capacityRules") }}</p>
      <p class="inbox-caption mt-2">{{ t("inboxReview.availabilityHelp") }}</p>
      <label
        v-if="props.account === undefined"
        class="inbox-label mt-4 max-w-sm"
        >{{ t("inboxQueue.account")
        }}<select :value="account" :disabled="!!busy" @change="selectAccount">
          <option value="">{{ t("inboxUX.selectInbox") }}</option>
          <option v-for="item in accounts" :key="item.id" :value="item.id">
            {{ item.name }}
          </option>
        </select></label
      >
    </div>
    <div v-if="loadFailed" role="alert" class="inbox-subsection">
      {{ t("inboxCapacity.loadError")
      }}<button class="outline small ml-2" @click="load" type="button">
        {{ t("common.retry") }}
      </button>
    </div>
    <p v-if="!account" class="inbox-subsection inbox-caption">
      {{ t("inboxUX.capacityInboxHelp") }}
    </p>
    <p
      v-else-if="loading && !rows.length"
      role="status"
      class="inbox-subsection inbox-caption"
    >
      {{ t("common.loading") }}
    </p>
    <div v-else-if="!rows.length && !loadFailed" class="inbox-empty">
      <UsersRound class="h-7 w-7" aria-hidden="true" />
      <h3>{{ t("inboxUX.capacityEmpty") }}</h3>
      <p>{{ t("inboxUX.capacityEmptyHelp") }}</p>
    </div>
    <div v-else-if="rows.length" class="inbox-table-wrap">
      <table class="inbox-table inbox-capacity-table">
        <thead>
          <tr>
            <th scope="col">{{ t("inboxUX.capacityAgent") }}</th>
            <th scope="col">{{ t("inboxUX.capacityActive") }}</th>
            <th scope="col">{{ t("inboxUX.capacityLimit") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.agent_id">
            <td class="inbox-capacity-agent">
              <p class="font-medium">
                {{ row.name
                }}<span v-if="row.inactive" class="inbox-caption block">{{
                  t("inboxQuality.inactiveAgent")
                }}</span>
              </p>
              <InboxAvailabilityBadge :available="row.available" />
              <InboxAssignmentRate :row="row" />
            </td>
            <td class="inbox-capacity-active">
              <span class="inbox-mobile-label inbox-caption">{{
                t("inboxUX.capacityActive")
              }}</span
              ><strong class="inbox-capacity-value tabular-nums">{{
                row.active
              }}</strong>
            </td>
            <td class="inbox-capacity-limit">
              <InboxAssignmentRate :row="row" />
              <form
                v-if="canWrite"
                class="inbox-capacity-limit-form"
                @submit.prevent="save(row)"
              >
                <label
                  ><span class="inbox-mobile-label inbox-caption">{{
                    t("inboxUX.capacityLimit")
                  }}</span
                  ><span class="sr-only">{{
                    t("inboxCapacity.limit", { name: row.name })
                  }}</span
                  ><input
                    v-model.number="row.max_active"
                    :aria-label="t('inboxCapacity.limit', { name: row.name })"
                    class="inbox-control w-20"
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    inputmode="numeric"
                    required
                    :aria-describedby="
                      'capacity-help-' +
                      row.agent_id +
                      (saveErrors[row.agent_id] || invalidLimit(row.max_active)
                        ? ' capacity-error-' + row.agent_id
                        : '')
                    "
                    :aria-invalid="
                      invalidLimit(row.max_active) || !!saveErrors[row.agent_id]
                    "
                    :disabled="!!busy || loadFailed"
                    @input="delete saveErrors[row.agent_id]"
                  /><span
                    :id="'capacity-help-' + row.agent_id"
                    class="inbox-caption"
                    >{{ t("inboxReview.unlimitedInput") }}</span
                  ></label
                ><button
                  type="submit"
                  :disabled="
                    !!busy ||
                    loadFailed ||
                    invalidLimit(row.max_active) ||
                    !limitChanged(row)
                  "
                  class="outline small"
                >
                  {{ t("common.save") }}
                </button>
              </form>
              <p
                v-if="canWrite && limitChanged(row)"
                class="inbox-caption mt-1"
                role="status"
              >
                {{ t("inboxReview.unsavedLimit") }}
              </p>
              <p
                v-if="saveErrors[row.agent_id] || invalidLimit(row.max_active)"
                :id="'capacity-error-' + row.agent_id"
                role="alert"
                class="text-sm text-destructive mt-1"
              >
                {{
                  invalidLimit(row.max_active)
                    ? t("inboxReview.limitRange")
                    : saveErrors[row.agent_id]
                }}
              </p>
              <span v-if="!canWrite">{{
                row.max_active || t("inboxCapacity.unlimited")
              }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <InboxCapacityPresets
      ref="presetEditor"
      v-if="canWrite && account && rows.length"
      :team="team"
      :account="account"
      :account-name="
        accounts.find((item) => item.id === account)?.name || account
      "
      :team-name="teamName"
      :agents="rows.map((row) => row.agent_id)"
      @applied="presetApplied()"
    />
  </section>
  <InboxRoutingPolicies
    v-if="enabled && account"
    ref="routingEditor"
    :team="team"
    :account="account"
    :agents="rows"
    :can-write="canWrite"
    :blocked="unsavedLimits"
    @applied="presetApplied()"
  />
</template>
