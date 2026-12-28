export type InboxQueueOrder =
  | "priority_waiting"
  | "latest_activity"
  | "longest_unanswered"
  | "newest"
  | "oldest"
  | "nearest_deadline";

export interface InboxQueueDiscovery {
  order?: InboxQueueOrder;
  timezone?: string;
  opened_from?: string;
  opened_before?: string;
  activity_from?: string;
  activity_before?: string;
}
import type { IntegrationIntent } from "./inboxIntegrations";
export interface InboxMessageVariable {
  key: string;
  label: string;
  scope: string;
  kind: string;
  archived?: boolean;
}
import type { messagesService } from "@/services/api";
export interface CapacityChange {
  agent_id: string;
  name: string;
  before: number;
  after: number;
}
export interface CapacityPreset {
  id: string;
  name: string;
  max_active: number;
}
export interface MissingInboxField extends FieldDefinition {
  required_now?: boolean;
  can_edit: boolean;
  editor_path?: string;
  handoff?: string;
}
export interface FieldRequirement {
  account_id?: string;
  team_id?: string;
  match?: "all" | "any";
  predicates: InboxPredicate[];
}
export interface InboxActionOutcome {
  index: number;
  type: string;
  status: string;
  reason: string;
  detail?: string;
}
export interface InboxConditionOutcome {
  field: string;
  label?: string;
  group: string;
  matched: boolean;
}
export interface InboxPredicate {
  field: "custom_field" | "status" | "priority" | "tag";
  definition_id?: string;
  operator: string;
  value?: FieldValue;
}
import { api } from "@/services/api";

export type FieldKind =
  | "text"
  | "email"
  | "url"
  | "number"
  | "date"
  | "boolean"
  | "select";
export type FieldValue = string | number | boolean | null;
export interface FieldDefinition {
  id: string;
  scope: "case" | "contact";
  key: string;
  label: string;
  description?: string;
  kind: FieldKind;
  options?: string[];
  required_on_resolve: boolean;
  archived_at?: string;
  revision?: number;
  conditional_required?: boolean;
  required_when?: FieldRequirement | null;
}
export interface FieldMatch {
  definition_id: string;
  value: FieldValue;
  operator?: string;
}

export interface InboxAction {
  integration_inputs?: Record<string, string>;
  personalise?: boolean;
  body_parameters?: Record<string, string>;
  header_parameters?: Record<string, string>;
  type:
    | "integration"
    | "assign"
    | "assign_team"
    | "snooze"
    | "tag"
    | "priority"
    | "status"
    | "note"
    | "send_text"
    | "send_template";
  value: string;
  duration_minutes?: number;
  consent_confirmed?: boolean;
}
export interface InboxWorkflowInput {
  kind: "macro" | "rule";
  name: string;
  description?: string;
  visibility?: "personal" | "team" | "organization";
  team_id?: string;
  trigger: string;
  position: number;
  actions: InboxAction[];
  conditions: InboxFilters;
  enabled?: boolean;
}
export interface InboxWorkflow extends InboxWorkflowInput {
  id: string;
  enabled_at?: string;
}
export interface InboxWorkflowRun {
  actor_id?: string;
  initiated_by_id?: string;
  sequenced?: boolean;
  next_action?: number;
  id: string;
  workflow_name: string;
  state: string;
  created_at: string;
  outcome?: string;
  actor_name?: string;
  account_name?: string;
  account_id?: string;
  contact_id?: string;
  contact_name?: string;
  case_id?: string;
  conditions_matched?: boolean;
  condition_outcomes?: InboxConditionOutcome[];
  action_outcomes?: InboxActionOutcome[];
  message_status?: string;
}
export interface InboxWorkflowPreview {
  integrations?: Record<number, IntegrationIntent>;
  deferred_actions?: Record<number, string[]>;
  case_id?: string;
  case_version?: number;
  condition_outcomes?: InboxConditionOutcome[];
  action_outcomes?: InboxActionOutcome[];
  actions_eligible?: boolean;
  trigger_text_is_synthetic?: boolean;
  matches: boolean;
  confirmation: string;
  actions: InboxAction[];
  send_unavailable: boolean;
  send_unavailable_reason?: string;
  recipient: { name: string; phone: string };
  account: string;
  reply?: {
    canned_response_id?: string;
    canned_name?: string;
    interactive?: Parameters<typeof messagesService.send>[1]["interactive"];
    missing_variables?: { key: string; reason: string }[];
    deferred_variables?: string[];
    text: string;
    header?: string;
    footer?: string;
    template?: string;
    template_key?: string;
    language?: string;
  };
}
export type CaseStatus =
  | "open"
  | "pending"
  | "waiting_customer"
  | "snoozed"
  | "resolved";
export type CasePriority = "low" | "normal" | "high" | "urgent";

export interface InboxCapacity {
  agent_id: string;
  name: string;
  max_active: number;
  active: number;
  available: boolean;
  inactive?: boolean;
  max_assignments?: number;
  window_seconds?: number;
  assignments?: number;
  rate_resumes_at?: string;
  rate_details_hidden?: boolean;
  assignment_reason?:
    | "capacity"
    | "unavailable"
    | "permission_required"
    | "rate_limited"
    | "invalid_config";
}
export interface InboxSLAPolicy {
  account_id: string;
  version_id?: string;
  first_reply_minutes: number;
  next_reply_minutes: number;
  resolution_minutes: number;
  timezone: string;
  business_hours: boolean;
  shifts: { Day: number; StartMinute: number; EndMinute: number }[];
  date_exceptions?:
    | {
        date: string;
        intervals: { start_minute: number; end_minute: number }[] | null;
      }[]
    | null;
}

export interface InboxSLATarget {
  status: string;
  deadline?: string;
  remaining_seconds: number;
  timezone?: string;
}
export interface InboxSLA {
  policy_name?: string;
  snooze_options?: { key: string; until: string; timezone: string }[];
  first_reply?: InboxSLATarget;
  next_reply?: InboxSLATarget;
  resolution?: InboxSLATarget;
  policy_version?: string;
  legacy?: boolean;
}
export interface InboxSLAHistoryRow {
  id: string;
  case_id: string;
  contact_id: string;
  contact_name: string;
  account_id: string;
  account_name: string;
  agent_name: string;
  team_name: string;
  policy_id: string;
  kind: string;
  started_at: string;
  deadline?: string;
  completed_at: string;
  working_seconds: number;
  budget_minutes: number;
  outcome: string;
  legacy: boolean;
}

export interface InboxCase {
  resolved_at?: string;
  next_reply_from?: string;
  first_human_reply_at?: string;
  last_inbound_at?: string;
  routing_reason?: string;
  sla?: InboxSLA;
  opened_at?: string;
  id: string;
  contact_id: string;
  account_id: string;
  team_id?: string;
  assignee_id?: string;
  status: CaseStatus;
  priority: CasePriority;
  version: number;
  snoozed_until?: string;
}

export interface CaseActivity {
  detail?: string;
  actor_name?: string;
  actor_id?: string;
  assignee_name?: string;
  team_name?: string;
  id: string;
  case_id: string;
  kind: string;
  created_at: string;
  from_status?: CaseStatus;
  to_status?: CaseStatus;
  from_priority?: CasePriority;
  to_priority?: CasePriority;
}

interface CaseUpdate {
  case_id?: string;
  version?: number;
  status?: CaseStatus;
  priority?: CasePriority;
  snoozed_until?: string;
}

type Envelope<T> = { data: T };
const conversationPath = (accountId: string, contactId: string) =>
  "/inbox/accounts/" +
  encodeURIComponent(accountId) +
  "/contacts/" +
  encodeURIComponent(contactId);

const fieldPath = (contact: string, account?: string) =>
  (account
    ? conversationPath(account, contact)
    : "/inbox/contacts/" + encodeURIComponent(contact)) + "/fields";
const workflowPath = (id: string) =>
  "/inbox/workflow-definitions/" + encodeURIComponent(id);
export const inboxService = {
  slaHistory: (filters: Record<string, string | number | undefined>) =>
    api.get<
      Envelope<{
        results: InboxSLAHistoryRow[];
        summary: {
          total: number;
          met: number;
          breached: number;
          unanswered: number;
          legacy: number;
        };
        has_more: boolean;
        filters: {
          agents: { id: string; name: string }[];
          policy_versions: {
            id: string;
            created_at: string;
            legacy: boolean;
          }[];
        };
      }>
    >("/inbox/sla/history", { params: filters }),
  exportSlaHistory: (filters: Record<string, string | number | undefined>) =>
    api.get<Blob>("/inbox/sla/history", {
      params: { ...filters, format: "csv" },
      responseType: "blob",
    }),

  teamCapacity: (team: string, account: string) =>
    api.get<Envelope<{ agents: InboxCapacity[] }>>(
      "/inbox/teams/" +
        encodeURIComponent(team) +
        "/capacity/" +
        encodeURIComponent(account),
    ),
  setTeamCapacity: (
    team: string,
    account: string,
    agent_id: string,
    max_active: number,
  ) =>
    api.put(
      "/inbox/teams/" +
        encodeURIComponent(team) +
        "/capacity/" +
        encodeURIComponent(account),
      { agent_id, max_active },
    ),
  slaPolicies: () =>
    api.get<Envelope<{ policies: InboxSLAPolicy[] }>>("/inbox/sla/policies"),
  setSlaPolicy: (id: string, policy: InboxSLAPolicy) =>
    api.put("/inbox/sla/policies/" + encodeURIComponent(id), policy),
  deleteSlaPolicy: (id: string) =>
    api.delete("/inbox/sla/policies/" + encodeURIComponent(id)),
  slaReport: (account: string, team: string, offset: number, all = false) =>
    api.get<
      Envelope<{
        cases: QueueCase[];
        has_more: boolean;
        summary: { total: number; breached: number; at_risk: number };
        updated_at: string;
      }>
    >("/inbox/sla/report", {
      params: {
        account_id: account || undefined,
        team_id: team || undefined,
        offset,
        all,
      },
    }),
  workflowDefinitions: (kind: "macro" | "rule") =>
    api.get<Envelope<{ workflows: InboxWorkflow[] }>>(
      "/inbox/workflow-definitions",
      { params: { kind } },
    ),
  createWorkflow: (input: InboxWorkflowInput) =>
    api.post("/inbox/workflow-definitions", input),
  updateWorkflow: (id: string, input: InboxWorkflowInput) =>
    api.put(workflowPath(id), input),
  deleteWorkflow: (id: string) => api.delete(workflowPath(id)),
  previewWorkflow: (id: string, case_id: string, trigger_text?: string) =>
    api.post<Envelope<InboxWorkflowPreview>>(workflowPath(id) + "/preview", {
      case_id,
      trigger_text,
    }),
  executeMacro: (
    id: string,
    case_id: string,
    run_id: string,
    confirmation: string,
  ) =>
    api.post<Envelope<{ run: InboxWorkflowRun }>>(
      workflowPath(id) + "/execute",
      { case_id, run_id, confirmation },
    ),
  workflowRuns: (case_id?: string, offset = 0) =>
    api.get<Envelope<{ runs: InboxWorkflowRun[]; has_more: boolean }>>(
      "/inbox/workflow-runs",
      { params: { case_id, offset } },
    ),
  automationState: () =>
    api.get<Envelope<{ enabled: boolean; dispatch_available: boolean }>>(
      "/inbox/automation",
    ),
  setAutomation: (enabled: boolean) =>
    api.put<Envelope<{ enabled: boolean; dispatch_available: boolean }>>(
      "/inbox/automation",
      { enabled },
    ),
  fieldDefinitions: (scope?: FieldDefinition["scope"]) =>
    api.get<Envelope<{ definitions: FieldDefinition[] }>>("/inbox/fields", {
      params: { scope },
    }),
  createFieldDefinition: (input: Omit<FieldDefinition, "id" | "archived_at">) =>
    api.post("/inbox/fields", input),
  updateFieldDefinition: (
    id: string,
    input: {
      description?: string;
      label?: string;
      required_on_resolve?: boolean;
      required_when?: FieldRequirement | null;
      revision?: number;
      archive?: boolean;
    },
  ) => api.put("/inbox/fields/" + encodeURIComponent(id), input),
  fieldValues: (contact: string, account?: string, case_id?: string) =>
    api.get<Envelope<{ subject_id: string; values: FieldMatch[] }>>(
      fieldPath(contact, account),
      { params: { case_id } },
    ),
  setFieldValue: (
    contact: string,
    account: string | undefined,
    definition: string,
    subject_id: string,
    value: FieldValue,
  ) =>
    api.put(
      fieldPath(contact, account) + "/" + encodeURIComponent(definition),
      { subject_id, value },
    ),
  resolutionRequirements: (account: string, contact: string) =>
    api.get<
      Envelope<{
        case_id: string;
        version: number;
        status?: CaseStatus;
        missing_fields: MissingInboxField[];
        contact_name?: string;
        account_name?: string;
      }>
    >(conversationPath(account, contact) + "/resolution"),
  completeAndResolve: (
    account: string,
    contact: string,
    case_id: string,
    version: number,
    values: FieldMatch[],
  ) =>
    api.post<Envelope<{ case: InboxCase }>>(
      conversationPath(account, contact) + "/resolve",
      { case_id, version, values },
    ),
  capacityPresets: () =>
    api.get<Envelope<{ presets: CapacityPreset[] }>>("/inbox/capacity-presets"),
  saveCapacityPreset: (
    input: { name: string; max_active: number },
    id?: string,
  ) =>
    id
      ? api.put("/inbox/capacity-presets/" + encodeURIComponent(id), input)
      : api.post("/inbox/capacity-presets", input),
  deleteCapacityPreset: (id: string) =>
    api.delete("/inbox/capacity-presets/" + encodeURIComponent(id)),
  previewCapacityPreset: (
    id: string,
    input: { team_id: string; account_id: string; agent_ids: string[] },
  ) =>
    api.post<Envelope<{ changes: CapacityChange[]; confirmation: string }>>(
      "/inbox/capacity-presets/" + encodeURIComponent(id) + "/preview",
      input,
    ),
  applyCapacityPreset: (
    id: string,
    input: {
      team_id: string;
      account_id: string;
      agent_ids: string[];
      confirmation: string;
    },
  ) =>
    api.post(
      "/inbox/capacity-presets/" + encodeURIComponent(id) + "/apply",
      input,
    ),
  assignmentOptions: (account: string, contact: string) =>
    api.get<
      Envelope<{
        case: InboxCase;
        agents: InboxCapacity[];
        can_override: boolean;
      }>
    >(conversationPath(account, contact) + "/assignment"),
  assignConversation: (
    account: string,
    contact: string,
    case_id: string,
    version: number,
    assignee_id: string | null,
    override_reason?: string,
  ) =>
    api.post<Envelope<{ case: InboxCase }>>(
      conversationPath(account, contact) + "/assignment",
      { case_id, version, assignee_id, override_reason },
    ),
  workload: (team_id?: string, account_id?: string, offset = 0) =>
    api.get<
      Envelope<{
        agents: (InboxCapacity & {
          team_id: string;
          team_name: string;
          account_id: string;
          account_name: string;
        })[];
        has_more: boolean;
        updated_at: string;
        unique_agents: number;
      }>
    >("/inbox/workload", {
      params: {
        team_id: team_id || undefined,
        account_id: account_id || undefined,
        offset,
      },
    }),
  previewMessage: (
    case_id: string,
    text: string,
    canned_response_id?: string,
  ) =>
    api.post<Envelope<InboxWorkflowPreview>>("/inbox/message-preview", {
      case_id,
      text,
      ...(canned_response_id ? { canned_response_id } : {}),
    }),
  messageVariables: () =>
    api.get<Envelope<{ variables: InboxMessageVariable[] }>>(
      "/inbox/message-variables",
    ),
  settings: () => api.get<Envelope<{ enabled: boolean }>>("/inbox/workflows"),
  queue: (
    filters: InboxFilters,
    offset = 0,
    include_counts = false,
    view_id?: string,
    discovery?: InboxQueueDiscovery,
    cursor?: string,
    revision?: string,
  ) =>
    api.get<
      Envelope<{
        cases: QueueCase[];
        has_more: boolean;
        counts?: Record<string, number>;
        next_cursor?: string;
        queue_revision?: string;
        updated_at?: string;
        discovery?: InboxQueueDiscovery;
        discovery_version?: number;
      }>
    >("/inbox/queue", {
      params: {
        filters: JSON.stringify(filters),
        offset,
        include_counts,
        view_id,
        ...(discovery ? { discovery: JSON.stringify(discovery) } : {}),
        ...(cursor ? { cursor } : {}),
        ...(revision ? { revision } : {}),
      },
    }),
  views: () =>
    api.get<
      Envelope<{
        views: SavedInboxView[];
        publish_teams?: { id: string; name: string }[];
      }>
    >("/inbox/views"),
  saveView: (
    name: string,
    filters: InboxFilters,
    team_id?: string,
    discovery?: InboxQueueDiscovery,
  ) =>
    api.post<Envelope<{ view: SavedInboxView }>>("/inbox/views", {
      name,
      filters,
      team_id,
      ...(discovery ? { discovery } : {}),
    }),
  updateView: (
    id: string,
    name: string,
    filters: InboxFilters,
    team_id?: string,
    discovery?: InboxQueueDiscovery,
  ) =>
    api.put("/inbox/views/" + encodeURIComponent(id), {
      name,
      filters,
      team_id,
      ...(discovery ? { discovery } : {}),
    }),
  deleteView: (id: string) =>
    api.delete("/inbox/views/" + encodeURIComponent(id)),
  bulk: (
    action: BulkInboxAction,
    items: { id: string; version: number }[],
    value?: string,
    override_reason?: string,
  ) =>
    api.post<Envelope<{ results: { id: string; result: BulkInboxResult }[] }>>(
      "/inbox/cases/bulk",
      {
        action,
        items,
        tag: action === "tag" ? value : undefined,
        assignee_id: action === "assign" ? value : undefined,
        override_reason,
      },
    ),
  setEnabled: (enabled: boolean) =>
    api.put<Envelope<{ enabled: boolean }>>("/inbox/workflows", { enabled }),
  summaries: (contacts: string[]) =>
    api.get<Envelope<{ cases: InboxCase[] }>>("/inbox/cases", {
      params: { contacts: contacts.join(",") },
    }),
  conversation: (
    accountId: string,
    contactId: string,
    case_id?: string,
    activity_before?: string,
  ) =>
    api.get<
      Envelope<{
        case: InboxCase | null;
        activity: CaseActivity[];
        current_case_id?: string;
        read_only?: boolean;
        activity_has_more?: boolean;
        activity_next_cursor?: string;
      }>
    >(conversationPath(accountId, contactId), {
      params: { case_id, activity_before },
    }),
  update: (accountId: string, contactId: string, input: CaseUpdate) =>
    api.put<Envelope<{ case: InboxCase }>>(
      conversationPath(accountId, contactId),
      input,
    ),
};

export type InboxQueue =
  | ""
  | "mine"
  | "unassigned"
  | "awaiting_reply"
  | "follow_ups";
export type BulkInboxAction = "assign" | "tag" | "resolve";
export type BulkInboxResult =
  | "updated"
  | "unavailable"
  | "stale"
  | "invalid"
  | "failed"
  | "required_fields"
  | "capacity";

export interface InboxFilters {
  search?: string;
  queue?: InboxQueue;
  account_id?: string;
  team_id?: string;
  assignee_id?: string;
  status?: CaseStatus;
  priority?: CasePriority;
  tags?: string[];
  fields?: FieldMatch[];
  match?: "all" | "any";
  predicates?: InboxPredicate[];
  message_contains?: string;
}

export interface QueueCase extends InboxCase {
  account_name: string;
  contact_name: string;
  message_preview?: string;
  assignee_name?: string;
  team_name?: string;
}

export interface SavedInboxView {
  id: string;
  owner_id: string;
  team_id?: string;
  name: string;
  filters: InboxFilters;
  discovery?: InboxQueueDiscovery;
  capabilities?: { edit: boolean; remove: boolean; share: boolean };
}
