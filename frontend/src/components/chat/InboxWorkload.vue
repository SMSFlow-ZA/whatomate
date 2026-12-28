<script setup lang="ts">
import { useInboxLive } from "@/composables/useInboxLive";
import InboxAssignmentRate from "./InboxAssignmentRate.vue";
import InboxRefreshStatus from "@/components/shared/InboxRefreshStatus.vue";
import InboxAvailabilityBadge from "@/components/shared/InboxAvailabilityBadge.vue";
import InboxCapacityUsage from "./InboxCapacityUsage.vue";
import { isInboxAccessFailure } from "@/lib/inboxAccess";
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { inboxService } from "@/services/inbox";
import { useAuthStore } from "@/stores/auth";
const props = defineProps<{ team?: string; account?: string }>();
const { t } = useI18n(),
  auth = useAuthStore(),
  rows = ref<
    Awaited<ReturnType<typeof inboxService.workload>>["data"]["data"]["agents"]
  >([]),
  loading = ref(false),
  failed = ref(false),
  updated = ref(""),
  offset = ref(0),
  more = ref(false),
  uniqueAgents = ref(0);
let generation = 0,
  timer: ReturnType<typeof setInterval> | undefined;
async function load() {
  if (document.visibilityState !== "visible") return;
  const request = ++generation;
  loading.value = true;
  try {
    const { data } = await inboxService.workload(
      props.team,
      props.account,
      offset.value,
    );
    if (request !== generation) return;
    rows.value = data.data.agents ?? [];
    more.value = data.data.has_more;
    uniqueAgents.value = data.data.unique_agents ?? 0;
    updated.value = new Date(data.data.updated_at).toLocaleTimeString();
    failed.value = false;
  } catch (error) {
    if (request === generation) {
      failed.value = true;
      if (isInboxAccessFailure(error)) {
        rows.value = [];
        uniqueAgents.value = 0;
        updated.value = "";
        more.value = false;
      }
    }
  } finally {
    if (request === generation) loading.value = false;
  }
}

watch(
  () => [props.team, props.account],
  () => {
    generation++;
    rows.value = [];
    uniqueAgents.value = 0;
    updated.value = "";
    failed.value = false;
    if (offset.value !== 0) offset.value = 0;
    else void load();
  },
);
watch(offset, load);
onMounted(() => {
  void load();
  timer = setInterval(load, 30000);
  document.addEventListener("visibilitychange", load);
});
onUnmounted(() => {
  generation++;
  clearInterval(timer);
  document.removeEventListener("visibilitychange", load);
});
const live = useInboxLive(
  () => ({
    kind: "workload",
    team_id: props.team || undefined,
    account_id: props.account || undefined,
  }),
  {
    blocked: () => loading.value,
    refresh: load,
    clear: () => {
      generation++;
      rows.value = [];
      offset.value = 0;
      uniqueAgents.value = 0;
      updated.value = "";
      loading.value = false;
    },
    denied: () => {
      generation++;
      rows.value = [];
      uniqueAgents.value = 0;
      updated.value = "";
      loading.value = false;
      failed.value = true;
    },
  },
);
</script>
<template>
  <section class="inbox-panel inbox-workload my-5" :aria-busy="loading">
    <div
      class="inbox-subsection flex flex-wrap items-center justify-between gap-3"
    >
      <div>
        <h3 class="inbox-section-heading">
          {{ t("inboxQuality.liveWorkload") }}
        </h3>
        <p v-if="updated && !failed" class="inbox-caption mt-1">
          {{
            t(
              "inboxReview.workloadSummary",
              { count: uniqueAgents },
              uniqueAgents,
            )
          }}
        </p>
      </div>
      <InboxRefreshStatus
        :state="live.state.value"
        :pending="live.pending.value"
        :updated="updated"
        :failed="failed"
        :busy="loading"
        @refresh="load"
      />
    </div>
    <aside class="inbox-information inbox-workload-help">
      <h4 class="font-medium">{{ t("inboxReview.workloadCountsTitle") }}</h4>
      <p>{{ t("inboxReview.workloadHelp") }}</p>
      <p>{{ t("inboxReview.availabilityHelp") }}</p>
    </aside>
    <div v-if="failed" class="inbox-notice" role="alert">
      {{ t("inboxCapacity.loadError")
      }}<button @click="load" type="button" class="outline small">
        {{ t("common.retry") }}
      </button>
    </div>
    <p v-if="loading && !rows.length" class="p-4" role="status">
      {{ t("common.loading") }}
    </p>
    <p v-else-if="!rows.length && !failed" class="inbox-empty">
      {{ t("inboxUX.capacityEmptyHelp") }}
    </p>
    <ul v-else class="inbox-list">
      <li
        v-for="row in rows"
        :key="[row.team_id, row.account_id, row.agent_id].join('/')"
        class="inbox-list-row inbox-workload-row"
      >
        <div class="inbox-list-copy">
          <p class="inbox-list-title">
            {{ row.name
            }}<span v-if="row.inactive" class="inbox-caption block">{{
              t("inboxQuality.inactiveAgent")
            }}</span>
          </p>
          <InboxAvailabilityBadge
            class="mt-1"
            :available="row.available"
          /><InboxAssignmentRate :row="row" />
        </div>
        <div class="inbox-workload-detail">
          <span class="inbox-caption">{{ t("inboxQueue.team") }}</span>
          <p>{{ row.team_name || t("inboxQuality.noTeam") }}</p>
        </div>
        <div class="inbox-workload-detail">
          <span class="inbox-caption">{{ t("inboxQueue.account") }}</span>
          <p>{{ row.account_name }}</p>
        </div>
        <InboxCapacityUsage :active="row.active" :maximum="row.max_active" />
        <RouterLink
          v-if="row.team_name && auth.hasPermission('teams', 'read')"
          :to="'/settings/teams/' + row.team_id"
          class="text-sm underline"
          >{{ t("inboxQuality.teamSettings") }}</RouterLink
        >
      </li>
    </ul>
    <div v-if="offset || more" class="inbox-subsection flex gap-2">
      <button
        :disabled="!offset || loading"
        @click="offset -= 100"
        type="button"
        class="outline small"
      >
        {{ t("inboxQueue.previous") }}</button
      ><button
        :disabled="!more || loading"
        @click="offset += 100"
        type="button"
        class="outline small"
      >
        {{ t("inboxQueue.next") }}
      </button>
    </div>
  </section>
</template>
