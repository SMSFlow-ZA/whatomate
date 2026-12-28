<script setup lang="ts">
import { useI18n } from "vue-i18n";
import InboxLiveStatus from "./InboxLiveStatus.vue";
import type { InboxLiveState } from "@/services/inboxLive";
defineProps<{
  state: InboxLiveState;
  pending?: boolean;
  updated?: string;
  failed?: boolean;
  busy?: boolean;
  disabled?: boolean;
}>();
defineEmits<{ refresh: [] }>();
const { t } = useI18n();
</script>
<template>
  <div class="inbox-refresh-status">
    <div class="inbox-refresh-status-copy">
      <InboxLiveStatus :state="state" :pending="pending" />
      <p v-if="updated" class="inbox-caption" role="status">
        {{
          t(
            failed ? "inboxReview.lastAvailableAt" : "inboxQuality.lastUpdated",
            { time: updated },
          )
        }}
      </p>
    </div>
    <button
      type="button"
      :disabled="busy || disabled"
      @click="$emit('refresh')"
      class="outline small"
    >
      {{ t("inboxQuality.refresh") }}
    </button>
  </div>
</template>
