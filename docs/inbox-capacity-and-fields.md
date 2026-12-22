# Agent workload and structured details

These interfaces use existing inbox permissions and business rules. They do not
enable rules, automatic replies or message dispatch.

## Read workload correctly

Open **Agent Analytics → Live inbox → Agent workload**. Filter by WhatsApp
account or team. Each row identifies the agent, their availability, team, inbox
and active-case limit. Availability is a status; it does not promise assignment
eligibility. Current permissions, account access and capacity are checked again
when an assignment is attempted.

Only Open and Pending cases count as active work. A person's workload is counted
per inbox across teams. If the person belongs to several teams, that inbox count
can appear on several rows. Do not add those repeated rows together. Use the
unique-agent count to understand the people in the selected scope.

Finite limits have a compact workload meter alongside the actual count. Unlimited
limits have no percentage meter. These indicate operational capacity, not employee
performance. Failed refreshes are labelled as failures; retained results carry
their last available timestamp rather than becoming a new zero-workload result.

## Configure capacity and routing

Open **Settings → Teams → a team → Inbox workload** and choose an inbox. Enter a
whole-number limit from 0 to 10000. **0 = Unlimited** appears next to the input.
An edited number is not saved until Save succeeds; an unsuccessful save retains
the draft and identifies the affected row. Lowering a limit does not discard
already assigned cases. Mobile uses stacked agent records with the same controls.

Capacity presets are reusable definitions. Expand the section, select a preset,
then review the affected team, inbox, agents and before/after limits before
applying. Selecting or editing a preset does not apply it. Later edits or removal
do not change previously copied limits. Context or membership changes invalidate
the review; obtain a new preview. A late response cannot replace another viewer's
list or restore an obsolete review.

The separate Routing policy section distinguishes applied settings from reusable
templates. A template only affects routing after its review and explicit apply.
Existing capacity-aware routing, overflow, authorised overrides and audit reasons
remain unchanged. See [routing policies](inbox-routing-policies.md).

## Define contact and case fields

Open **Settings → Custom fields**. The list separates field name/key, scope, type
and actions. Contact and Case badges use text as well as colour. Search, scope
filtering and archived-field navigation remain available. Archive preserves
recorded values; existing historical filters keep their meaning.

Contact values belong to the contact; Case values belong to a particular enquiry.
For a new field, the generated key is shown separately from its advanced override.
Renaming an existing label does not change that field's identity. Existing scope,
type and select choices remain fixed. A single-select field accepts 1–100 unique
choices, each at most 100 characters, with case-sensitive matching. Its creation
screen highlights that choices cannot be changed after creation.

## Complete and resolve safely

If resolution needs information, **Complete required details** identifies the
customer, inbox and case, then shows each missing field with scope and help text.
Desktop uses a centred dialog; mobile uses a scrollable bottom sheet with the
actions outside the scrolling body. Closing and keyboard focus retain the normal
dialog controls.

**No** is a valid yes/no answer. **0** is a valid number. Neither is the same as
an unanswered field. Save and resolve submits the permitted values with the case
version and resolves them in one transaction. Validation identifies the affected
field; failed or stale operations preserve the draft and require the appropriate
correction or refresh. No customer message is sent by resolution.

A required field never grants editing permission. Restricted fields explain the
authorised handoff and keep resolution blocked until the requirement is met.
Compact editors retain Save/Cancel, unsaved-change protection and inline errors
associated with their input. Archived/read-only values stay distinguishable.
