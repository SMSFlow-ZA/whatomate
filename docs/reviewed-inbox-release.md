# Reviewed inbox release

This release combines the inbox refinements with the existing optional managed
WhatsApp connector, imported initial-administrator verifier and read-only Chat
and Templates interface. It does not enable a provider, rule, external action or
customer-onboarding flow by itself.

## Included workflows

- Conversation lifecycle, priorities, snooze, case activity and historical cases.
- Queues, scoped saved views, reviewed bulk actions, sorting and date discovery.
- Macros, ordered event rules, preflight, scoped run history and emergency stops.
- Immutable response policies, working calendars, deadline and historical reports.
- Agent capacity, overflow, previewed presets and routing eligibility.
- Validated contact/case fields and atomic completion before resolution.
- Reviewed message personalisation, saved replies and interactive choices.
- Approved workflow integrations, selected outputs and explicit uncertain-outcome recovery.
- Conditional response policies, calendar exceptions and internal response alerts.
- Guided intake, scoped routing policies, live invalidation and audit investigation.

See the individual inbox guides for permissions, prerequisites and limitations.
New organizations retain the existing opt-in semantics. Existing settings and
case policy snapshots are preserved; no background task enables automation.

## Integration safeguards

- Reading a conversation without Chat write permission preserves unread state and
  sends no read receipt. Writable inspection stays scoped to the selected account;
  SMS is never treated as a WhatsApp read receipt or reply window.
- A global outbound hold also holds pending inbox replies without claiming them.
  Organization and workflow permission/eligibility checks remain independently
  required at execution.
- Audited organization joins verify supported imported credentials without
  moving the user's native organization or bypassing membership safeguards.
- Managed-number ownership and audit recording are retained together during
  ordinary account edits. Manual operations cannot replace a managed binding.
- Failed queue refreshes retain the previous enquiries, prevent unconfirmed
  paging and offer a single explicit Retry. Successful retry restores focus.
- Inbox phone masking is read once for a report or bulk request. If the privacy
  setting cannot be read, the request returns an error before exposing recipient
  names or applying bulk changes; it never assumes masking is disabled.

## Upgrade and recovery

Use an application/database recovery point and retain the previous source/image
pair before upgrading. Schema changes are additive. Restore pending outbound work
under the documented dispatch/reconciliation holds; do not replay unknown sends.
The optional connector stays disabled for installations that do not configure it.
Normal multi-organization and Whatomate branding defaults remain available.
