# Reviewing workflows and response targets

## Rules and macros

Open **Settings → Inbox workflows**. Rules run automatically when their configured
event occurs; macros are selected and reviewed by an agent. Cards identify the
account, conditions and actions. Rule cards also show their order and trigger.
Macro visibility controls who can discover a macro, not permission to execute it.
An integration action can affect an external service, even when it sends no reply.

The automation safety section keeps the current automatic-reply status visible.
Its separate controls pause automatic replies or stop eligible pending work by
run identifier. A stop cannot recall an operation already submitted. Existing
permissions still apply, and stopping a run does not disable its rule.

Create a macro using **New macro**. Author its conditions and numbered actions in
one form, then review the conditions and predicted sequence below the editor.
An internal note is visible to the team and is not sent to the customer. The
advanced condition group retains its explicit all/any matching behaviour.

**Dry run** opens a preview, not an execution. Choose an accessible case and
select **Review actions**. The result identifies the account, case reference,
conditions and predicted actions. Reply previews retain the exact recipient and
authored content even when sending is unavailable. A held reply is not presented
as ready. Previewing creates no case changes, messages or execution records.
Predicted eligibility is checked again when the macro is applied.

In Chat, selecting a macro opens its review stage. Confirming customer-facing
content remains a separate action. On mobile, the full-width sheet offers search,
action summaries, **Back to macros** and separate workflow activity. Settings use
a compact section selector instead of horizontally overflowing tabs.

Workflow history contains actual execution records. Review each action's outcome
and run identifier; an uncertain submitted operation requires reconciliation,
not a new run. Newly created or cloned rules remain disabled until explicitly
enabled. Previewing and layout changes do not enable automatic replies.

## Live and completed response targets

Open **Agent Analytics → Live inbox**. **Live targets** shows currently outstanding
obligations; **Completed response targets** reports finished target cycles. Their
totals count different things and must not be combined as case counts.

Live summary cards show breached, at-risk and outstanding work. Read them alongside
the connection status, last successful update and refresh control. Loading or
failure states identify when the displayed snapshot may be stale. A failed or
unavailable report must not be read as a fresh report with no outstanding work.

Completed reports distinguish **Met**, **Breached** and **Unanswered** outcomes.
One case can contribute several reply cycles and a resolution cycle. Rows label
the account, team, agent, target, completion time, configured allowance, actual
working time, policy version and case reference. Open the case link to inspect
the matching conversation and account.

Date filters use the browser timezone displayed beside the fields. **Apply
filters** before exporting; CSV timestamps remain UTC. Export is unavailable
while filters are unapplied, results failed or loading, or an export is already
running. Results from an earlier account or team are discarded if context changes.
Reporting and export retain the viewer's existing access scope.

## Targets beside the conversation

Expand **Response targets** below the case controls for deadlines, timezones and
policy details. Individual target states remain visible when collapsed, including
at-risk and breached reply obligations. **Waiting for customer** pauses only the
resolution clock; human reply targets continue. Pending and Snoozed do not create
additional clock pauses. Policy changes affect new cases; existing cases keep
their assigned immutable version. These are internal response targets and do not
by themselves establish a contractual service-level agreement.

## Release checks

- Check workflow settings, macro selection and reports on desktop and narrow
  mobile screens, in both themes and with keyboard navigation.
- Verify note-only, blocked reply and external-integration previews. A preview
  must never execute an action or create a run.
- Verify account/team switches invalidate old reports and in-flight exports;
  errors must distinguish unavailable data from a current empty report.
- Check completed cycle counts and case links against synthetic source records.
- Re-run authorization, stale confirmation, closed-window/template, duplicate-send,
  reconciliation, policy-version, business-calendar and reporting-scope tests.
- Preserve rule activation, automatic-reply holds and channel dispatch settings.
