import type { InboxCase, QueueCase } from "@/services/inbox";

/** Update displayed facts, retaining page membership, ordering and scoped identities. */
export function reflectCaseUpdate(
  row: QueueCase,
  update?: InboxCase,
): QueueCase {
  if (
    !update ||
    update.id !== row.id ||
    update.account_id !== row.account_id ||
    update.contact_id !== row.contact_id ||
    update.version < row.version
  )
    return row;
  return {
    ...row,
    status: update.status,
    priority: update.priority,
    version: update.version,
    snoozed_until: update.snoozed_until,
    resolved_at: update.resolved_at,
    sla: update.sla,
  };
}
