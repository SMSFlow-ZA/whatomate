<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { api } from "@/services/api";

type PlanStatus = {
  enabled: boolean;
  enforced: boolean;
  limits: {
    max_organizations: number;
    max_users: number;
    max_numbers: number;
    max_storage_bytes: number;
  };
  usage: {
    organizations: number;
    users: number;
    numbers: number;
    storage_bytes: number;
  };
  over_limit: { users: boolean; numbers: boolean; storage: boolean };
};
const route = useRoute();
const status = ref<PlanStatus | null>(null);
const refreshing = ref(false);
const unavailable = ref(false);
const checkedAt = ref<Date | null>(null);
let active = true;
const gib = (value: number) =>
  (value / 1073741824).toLocaleString(undefined, { maximumFractionDigits: 2 });
const resources = computed(() => {
  const plan = status.value;
  if (!plan) return [];
  return [
    {
      label: "Customer users",
      used: plan.usage.users,
      limit: plan.limits.max_users,
      display: `${plan.usage.users} / ${plan.limits.max_users}`,
    },
    {
      label: "WhatsApp numbers",
      used: plan.usage.numbers,
      limit: plan.limits.max_numbers,
      display: `${plan.usage.numbers} / ${plan.limits.max_numbers}`,
    },
    {
      label: "Stored media",
      used: plan.usage.storage_bytes,
      limit: plan.limits.max_storage_bytes,
      display: `${gib(plan.usage.storage_bytes)} / ${gib(plan.limits.max_storage_bytes)} GiB`,
    },
  ];
});
async function refresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    const response = await api.get("/plan");
    if (!active) return;
    status.value = response.data.data.enabled ? response.data.data : null;
    checkedAt.value = new Date();
    unavailable.value = false;
  } catch {
    if (active) unavailable.value = true;
  } finally {
    if (active) refreshing.value = false;
  }
}
onMounted(refresh);
onBeforeUnmount(() => {
  active = false;
});
watch(() => route.fullPath, refresh);
</script>

<template>
  <section
    v-if="status?.enforced || unavailable"
    aria-label="Plan usage"
    :aria-busy="refreshing"
    class="shrink-0 border-b border-border bg-muted/40 px-4 py-2 text-base text-foreground"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <strong>Plan usage</strong>
      <button
        type="button"
        class="min-h-[44px] rounded px-2 text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
        :disabled="refreshing"
        @click="refresh"
      >
        {{
          refreshing
            ? "Refreshing usage…"
            : unavailable
              ? "Retry usage check"
              : "Refresh usage"
        }}
      </button>
    </div>
    <dl v-if="status?.enforced" class="flex flex-wrap gap-x-6 gap-y-2">
      <div>
        <dt class="text-sm text-foreground/80">Organization</dt>
        <dd>
          {{ status.usage.organizations }} /
          {{ status.limits.max_organizations }}
        </dd>
      </div>
      <div v-for="resource in resources" :key="resource.label">
        <dt class="text-sm text-foreground/80">{{ resource.label }}</dt>
        <dd>
          {{ resource.display }}
          <span
            v-if="resource.used >= resource.limit"
            class="ml-1 font-medium"
            >{{
              resource.used > resource.limit ? "· Over limit" : "· At limit"
            }}</span
          >
        </dd>
      </div>
    </dl>
    <p v-if="unavailable" role="status" class="mt-2">
      Usage could not be refreshed.
      {{
        checkedAt
          ? "Showing the last successful check; current usage is unconfirmed."
          : "Usage is unavailable, not zero. Retry to check your allowances."
      }}
    </p>
    <p
      v-if="checkedAt && status?.enforced"
      class="mt-1 text-sm text-foreground/80"
    >
      Last successful check:
      <time :datetime="checkedAt.toISOString()">{{
        checkedAt.toLocaleString()
      }}</time>
    </p>
    <details v-if="status?.enforced" class="mt-2 text-sm text-foreground/80">
      <summary class="cursor-pointer py-1">What counts towards usage?</summary>
      <p class="mt-1">
        Customer users include inactive users. Verified support access is
        separate. All saved WhatsApp numbers count, including pending and
        inactive accounts. Stored media includes uploads and audio, measured in
        GiB. Existing data is retained if allowances are reduced; new additions
        must fit the remaining allowance. One organization per managed
        workspace.
      </p>
    </details>
  </section>
</template>
