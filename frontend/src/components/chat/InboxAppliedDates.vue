<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { inboxDateDraft } from "@/lib/inboxDiscovery";
import type { InboxQueueDiscovery } from "@/services/inbox";
const props = defineProps<{ discovery: InboxQueueDiscovery }>();
const { t } = useI18n();
const dates = computed(() => inboxDateDraft(props.discovery));
</script>
<template>
  <div class="inbox-applied-dates grid gap-2">
    <p class="inbox-caption">
      {{ t("inboxDiscovery.appliedDates", { timezone: discovery.timezone }) }}
    </p>
    <dl class="grid gap-2 text-xs">
      <template v-if="dates.exact">
        <template
          v-for="key in [
            'opened_from',
            'opened_before',
            'activity_from',
            'activity_before',
          ] as const"
          :key="key"
          ><div v-if="discovery[key]" class="break-words">
            <dt class="font-medium">{{ t("inboxDiscovery." + key) }}</dt>
            <dd>{{ discovery[key] }}</dd>
          </div></template
        >
      </template>
      <template v-else>
        <template v-for="group in ['opened', 'activity'] as const" :key="group">
          <div
            v-if="
              group === 'opened'
                ? discovery.opened_from || discovery.opened_before
                : discovery.activity_from || discovery.activity_before
            "
            class="break-words"
          >
            <dt class="font-medium">{{ t("inboxDiscovery." + group) }}</dt>
            <dd>
              {{ t("inboxDiscovery.from") }}
              {{
                dates.draft[
                  group === "opened" ? "openedFrom" : "activityFrom"
                ] || t("inboxDiscovery.anyStart")
              }}
              · {{ t("inboxDiscovery.through") }}
              {{
                dates.draft[
                  group === "opened" ? "openedThrough" : "activityThrough"
                ] || t("inboxDiscovery.anyEnd")
              }}
            </dd>
          </div>
        </template>
      </template>
    </dl>
  </div>
</template>
