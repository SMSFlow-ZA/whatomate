<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { inboxService, type InboxSLAHistoryRow } from "@/services/inbox";
import InboxSummary from "@/components/shared/InboxSummary.vue";
import { isInboxAccessFailure } from "@/lib/inboxAccess";
const props = defineProps<{ account?: string; team?: string }>();
const { t, locale } = useI18n();
const today = new Date(),
  prior = new Date();
prior.setDate(prior.getDate() - 30);
const localDate = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
const from = ref(localDate(prior)),
  to = ref(localDate(today)),
  agent = ref(""),
  policy = ref(""),
  kind = ref(""),
  offset = ref(0),
  more = ref(false),
  rows = ref<InboxSLAHistoryRow[]>([]),
  busy = ref(false),
  failed = ref(false),
  exporting = ref(false);
const summary = ref({
  total: 0,
  met: 0,
  breached: 0,
  unanswered: 0,
  legacy: 0,
});
const agents = ref<{ id: string; name: string }[]>([]),
  versions = ref<{ id: string; created_at: string; legacy: boolean }[]>([]);
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const formatDate = (value: string) =>
  new Date(value).toLocaleString(locale.value, {
    timeZone: timezone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const applied = ref<Record<string, string | number | undefined>>(),
  exportError = ref(false);
let generation = 0;
function filters() {
  const end = new Date(to.value + "T00:00:00");
  end.setDate(end.getDate() + 1);
  return {
    from: new Date(from.value + "T00:00:00").toISOString(),
    to: end.toISOString(),
    account_id: props.account || undefined,
    team_id: props.team || undefined,
    agent_id: agent.value || undefined,
    policy_id: policy.value || undefined,
    kind: kind.value || undefined,
    offset: offset.value,
  };
}
const unapplied = computed(() => {
  try {
    const current = filters();
    return (
      !!applied.value &&
      ["from", "to", "agent_id", "policy_id", "kind"].some(
        (key) => current[key as keyof typeof current] !== applied.value?.[key],
      )
    );
  } catch {
    return true;
  }
});
function applyFilters() {
  generation++;
  exportError.value = false;
  offset.value = 0;
  try {
    const next = filters();
    if (Date.parse(next.from) >= Date.parse(next.to))
      throw new Error("Invalid date range");
    applied.value = next;
    void load();
  } catch {
    failed.value = true;
  }
}
async function load() {
  if (!applied.value) return;
  const request = ++generation;
  busy.value = true;
  try {
    const { data } = await inboxService.slaHistory({
      ...applied.value,
      offset: offset.value,
    });
    if (request !== generation) return;
    rows.value = data.data.results;
    summary.value = data.data.summary;
    more.value = data.data.has_more;
    agents.value = data.data.filters?.agents ?? [];
    versions.value = data.data.filters?.policy_versions ?? [];
    failed.value = false;
  } catch (error) {
    if (request === generation) {
      failed.value = true;
      if (isInboxAccessFailure(error)) {
        rows.value = [];
        agents.value = [];
        versions.value = [];
        more.value = false;
        summary.value = {
          total: 0,
          met: 0,
          breached: 0,
          unanswered: 0,
          legacy: 0,
        };
      }
    }
  } finally {
    if (request === generation) busy.value = false;
  }
}
async function download() {
  if (
    !applied.value ||
    unapplied.value ||
    busy.value ||
    failed.value ||
    exporting.value
  )
    return;
  const request = generation;
  const scope = JSON.stringify([props.account, props.team]);
  const snapshot = { ...applied.value };
  exporting.value = true;
  exportError.value = false;
  try {
    const { data } = await inboxService.exportSlaHistory(snapshot);
    if (
      request !== generation ||
      scope !== JSON.stringify([props.account, props.team])
    )
      return;
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "inbox-response-targets.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    if (request === generation) exportError.value = true;
  } finally {
    exporting.value = false;
  }
}
watch(
  () => [props.account, props.team],
  () => {
    offset.value = 0;
    generation++;
    rows.value = [];
    agents.value = [];
    versions.value = [];
    exportError.value = false;
    agent.value = "";
    policy.value = "";
    applyFilters();
  },
);
onMounted(applyFilters);
onUnmounted(() => generation++);
function pageBy(delta: number) {
  offset.value = Math.max(0, offset.value + delta);
  void load();
}
</script>
<template>
  <section class="inbox-panel my-5">
    <div class="inbox-subsection">
      <h3 class="inbox-section-heading">
        {{ t("inboxQuality.historicalTargets") }}
      </h3>
      <p class="inbox-caption mt-2">{{ t("inboxQuality.historicalHelp") }}</p>
      <form
        class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        @submit.prevent="applyFilters"
      >
        <label class="inbox-label"
          >{{ t("inboxSla.from") }} ({{ timezone }})<input
            v-model="from"
            type="date"
            required /></label
        ><label class="inbox-label"
          >{{ t("inboxSla.to") }} ({{ timezone }})<input
            v-model="to"
            type="date"
            required /></label
        ><label class="inbox-label"
          >{{ t("inboxQueue.assignee")
          }}<select v-model="agent">
            <option value="">{{ t("inboxSla.any") }}</option>
            <option
              v-for="option in agents"
              :key="option.id"
              :value="option.id"
            >
              {{ option.name }}
            </option>
          </select></label
        ><label class="inbox-label"
          >{{ t("inboxQuality.policyVersion")
          }}<select v-model="policy">
            <option value="">{{ t("inboxSla.any") }}</option>
            <option
              v-for="option in versions"
              :key="option.id"
              :value="option.id"
            >
              {{ new Date(option.created_at).toLocaleDateString() }} ·
              {{ option.id.slice(0, 8)
              }}{{ option.legacy ? " · " + t("inboxQuality.legacy") : "" }}
            </option>
          </select></label
        ><label class="inbox-label"
          >{{ t("inboxQuality.target")
          }}<select v-model="kind">
            <option value="">{{ t("inboxSla.any") }}</option>
            <option
              v-for="target in ['first_reply', 'next_reply', 'resolution']"
              :key="target"
              :value="target"
            >
              {{ t("inboxSla.target." + target) }}
            </option>
          </select></label
        >
        <div class="flex items-end gap-2">
          <button :disabled="busy" type="button">
            {{ t("inboxQuality.applyFilters") }}</button
          ><button
            type="button"
            :disabled="exporting || busy || failed || unapplied || !applied"
            @click="download"
            class="outline"
          >
            {{ t("inboxQuality.exportCsv") }}
          </button>
        </div>
      </form>
      <p v-if="unapplied" class="inbox-notice mt-3" role="status">
        {{ t("inboxReview.unappliedFilters") }}
      </p>
      <p v-if="exportError" role="alert" class="inbox-notice mt-3">
        {{ t("inboxQuality.exportError") }}
      </p>
      <InboxSummary
        v-if="!busy && !failed"
        class="mt-4"
        :label="t('inboxQuality.historicalTargets')"
        :items="[
          {
            key: 'completed',
            label: t('inboxPresentation.completed'),
            count: summary.total,
          },
          {
            key: 'met',
            label: t('inboxSla.state.met'),
            count: summary.met,
            tone: 'success',
          },
          {
            key: 'breached',
            label: t('inboxPresentation.breached'),
            count: summary.breached,
            tone: 'danger',
          },
          {
            key: 'unanswered',
            label: t('inboxPresentation.unanswered'),
            count: summary.unanswered,
            tone: 'warning',
          },
        ]"
      />
      <p v-if="!busy && !failed" class="inbox-caption mt-2">
        {{ t("inboxPresentation.cycleTotals") }}
      </p>
      <p v-if="!busy && !failed && summary.legacy" class="inbox-caption mt-2">
        {{ t("inboxQuality.legacyHelp") }}
      </p>
    </div>
    <p v-if="busy" role="status" class="p-4">{{ t("common.loading") }}</p>
    <div v-else-if="failed" role="alert" class="inbox-notice">
      {{ t("inboxSla.loadError") }}
      <button @click="load" type="button" class="outline small">
        {{ t("common.retry") }}
      </button>
    </div>
    <p v-else-if="!rows.length" class="inbox-empty">
      {{ t("inboxQuality.historyEmpty") }}
    </p>
    <ul v-else class="inbox-list">
      <li v-for="row in rows" :key="row.id" class="inbox-list-row">
        <div class="inbox-list-copy">
          <RouterLink
            class="inbox-list-title underline"
            :to="{
              name: 'chat-conversation',
              params: { contactId: row.contact_id },
              query: {
                inbox_account: row.account_name,
                inbox_account_id: row.account_id,
                case_id: row.case_id,
              },
            }"
            >{{ row.contact_name || t("inboxQueue.unnamed") }}</RouterLink
          >
          <dl class="inbox-workflow-facts mt-3">
            <div>
              <dt>{{ t("inboxQueue.account") }}</dt>
              <dd>{{ row.account_name }}</dd>
            </div>
            <div>
              <dt>{{ t("inboxQueue.team") }}</dt>
              <dd>{{ row.team_name || t("inboxQuality.noTeam") }}</dd>
            </div>
            <div>
              <dt>{{ t("inboxQueue.assignee") }}</dt>
              <dd>{{ row.agent_name || t("inboxQuality.formerUser") }}</dd>
            </div>
            <div>
              <dt>{{ t("inboxQuality.target") }}</dt>
              <dd>{{ t("inboxSla.target." + row.kind) }}</dd>
            </div>
            <div>
              <dt>{{ t("inboxPresentation.completedAt") }}</dt>
              <dd>
                <time :datetime="row.completed_at">{{
                  formatDate(row.completed_at)
                }}</time>
                · {{ timezone }}
              </dd>
            </div>
            <div>
              <dt>{{ t("inboxPresentation.configuredTarget") }}</dt>
              <dd>
                {{
                  t("inboxPresentation.durationMinutes", {
                    count: row.budget_minutes,
                  })
                }}
              </dd>
            </div>
            <div>
              <dt>{{ t("inboxPresentation.elapsedWorking") }}</dt>
              <dd>
                {{
                  t("inboxPresentation.durationMinutes", {
                    count: Math.ceil(row.working_seconds / 60),
                  })
                }}
              </dd>
            </div>
            <div>
              <dt>{{ t("inboxQuality.policyVersion") }}</dt>
              <dd class="break-all">
                {{ row.policy_id
                }}<span v-if="row.legacy">
                  · {{ t("inboxQuality.legacy") }}</span
                >
              </dd>
            </div>
            <div>
              <dt>{{ t("inboxPresentation.caseReference") }}</dt>
              <dd class="break-all">{{ row.case_id }}</dd>
            </div>
          </dl>
        </div>
        <span class="inbox-target-badge" :data-state="row.outcome">{{
          t("inboxSla.state." + row.outcome)
        }}</span>
      </li>
    </ul>
    <div v-if="offset || more" class="inbox-subsection flex gap-2">
      <button
        :disabled="!offset || busy"
        @click="pageBy(-50)"
        type="button"
        class="outline small"
      >
        {{ t("inboxQueue.previous") }}</button
      ><button
        :disabled="!more || busy"
        @click="pageBy(50)"
        type="button"
        class="outline small"
      >
        {{ t("inboxQueue.next") }}
      </button>
    </div>
  </section>
</template>
