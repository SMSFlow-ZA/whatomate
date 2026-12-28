# Reviewed inbox contribution map

These are independently testable, stacked contribution packages. Each draft targets its stated prerequisite, not the application's managed deployment branch. Substantial feature submission to upstream main follows proposal discussion and prerequisite merges. This map does not imply maintainer acceptance.

| Reviewed area | Focused packages | What the follow-up adds |
| --- | --- | --- |
| Conversation lifecycle | upstream #678; fork #22 | Prospective cases, status/priority, snooze, history, stable case links and accessible actions |
| Queues and bulk work | fork #14, #19, #27 | Mine, unassigned/follow-ups, scoped counts, richer rows, typed views, reviewed bulk actions and server-side discovery |
| Macros and rules | fork #15, #20 | Context-bound preflight, visibility, clone-disabled rules, team assignment, ordered actions, snooze and run history |
| Response targets | fork #18, #26 | Immutable prospective policies, business calendars, current risk, history/CSV, conditional selection and optional internal notices |
| Capacity and routing | fork #16, #23, #29 | Atomic reservations, overflow, availability/workload, copy-only presets and reviewed routing/assignment pacing |
| Contact and case fields | fork #17, #21, #28 | Typed fields, archived history, conditional resolution requirements, atomic completion and consented guided intake |
| Safe personalisation | fork #24 | Explicit variables and saved replies, exact recipient/account/content review, safe missing-value handling and durable send identity |
| Workflow integrations | fork #25 | Operator-approved endpoints, encrypted credentials, bounded HTTPS, declared inputs/outputs and uncertain-outcome reconciliation |
| Advanced queue discovery | fork #27 | Six stable server-side orders, timezone-aware date ranges, saved discovery and snapshot pagination |
| Guided intake | fork #28 | Exact prompt/form correlation, explicit consent, encrypted staging, safe handoff and scoped outcome summaries |
| Named routing | fork #29 | Review-before-apply templates, copied limits, assignment rates and durable receipts |
| Live updates | Separate follow-up on #29 | Scoped content-free hints, current authorization, draft preservation, fresh authenticated tickets, reconnect/polling recovery |
| Audit investigation | Separate follow-up on live updates | Scoped filters/detail, truthful legacy labels, redacted diffs, separate export authority and bounded resumable CSV |

## Defaults and migration

Inbox workflows remain an organization opt-in. New rules and intake mappings remain disabled. No package enables automatic replies or customer sending. Response policy edits apply to new cases; existing cases keep their assigned immutable version. Existing routing limits change only after an authorized review/apply operation. Native branding and multi-organization operation are retained.

Legacy form answer storage already supplied by upstream #664 remains intact. Existing native canned placeholders and upstream SSO/organization behavior are retained instead of duplicated. Managed hosting, provisioning, billing and private support/session policy are outside these generic packages.

## Review order and evidence

Follow the base branch shown on each PR. Every package contains deterministic backend/frontend regressions, its relevant native Chromium journey and original synthetic screenshots. The final combined branch additionally exercises the integrated browser matrix and offline encrypted restore/previous-image rollback. Local results are reported separately from hosted checks; an empty or pending hosted check is not a pass.

See each `inbox-*.md` guide in this directory for usage, limits, upgrade behavior and screenshots. No genuine provider credentials or customer data are used in the fixtures.
