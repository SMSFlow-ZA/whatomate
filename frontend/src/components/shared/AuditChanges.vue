<script setup lang="ts">
import type { AuditLogEntry } from "@/services/api";
import { auditValue } from "@/lib/auditInvestigation";
import { formatLabel } from "@/lib/utils";
defineProps<{ log: AuditLogEntry }>();
</script>
<template>
  <dl v-if="log.changes?.length" class="audit-changes space-y-4">
    <div
      v-for="(change, index) in log.changes"
      :key="index"
      class="min-w-0 border-b border-border pb-4 last:border-0 last:pb-0"
    >
      <dt class="font-medium break-words">{{ formatLabel(change.field) }}</dt>
      <dd class="audit-change-values mt-2 text-sm">
        <div
          v-if="log.action === 'updated' || log.action === 'deleted'"
          class="audit-change-value min-w-0"
        >
          <span class="text-muted-foreground">Previous value</span>
          <p class="whitespace-pre-wrap [overflow-wrap:anywhere] mt-1">
            {{ auditValue(change.old_value) }}
          </p>
        </div>
        <div v-if="log.action !== 'deleted'" class="audit-change-value min-w-0">
          <span class="text-muted-foreground">{{
            log.action === "event" ? "Recorded value" : "New value"
          }}</span>
          <p class="whitespace-pre-wrap [overflow-wrap:anywhere] mt-1">
            {{ auditValue(change.new_value) }}
          </p>
        </div>
      </dd>
    </div>
  </dl>
  <p v-else class="audit-change-empty text-sm text-muted-foreground">
    No field changes are available for this record. Security events can record
    an outcome without a configuration change.
  </p>
</template>

<style scoped>
.audit-change-values { display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
@media (min-width: 640px) { .audit-change-values { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

.audit-change-value,
.audit-change-empty {
  padding: 0.875rem;
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  border-radius: 0.5rem;
  background: color-mix(in srgb, currentColor 4%, transparent);
  overflow-wrap: anywhere;
}
</style>
