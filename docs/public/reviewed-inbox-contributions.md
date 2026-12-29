# Reviewed inbox contribution map

These are independently testable, stacked contribution packages. Each draft targets its stated prerequisite, not the application's managed deployment branch. Substantial feature submission to upstream main follows proposal discussion and prerequisite merges. This map does not imply maintainer acceptance.

| Reviewed area | Focused packages | What the follow-up adds |
| --- | --- | --- |
| Conversation lifecycle | [upstream #678](https://github.com/shridarpatil/whatomate/pull/678); [fork #22](https://github.com/SMSFlow-ZA/whatomate/pull/22) | Prospective cases, status/priority, snooze, history, stable case links and accessible actions |
| Queues and bulk work | [fork #14](https://github.com/SMSFlow-ZA/whatomate/pull/14), [#19](https://github.com/SMSFlow-ZA/whatomate/pull/19), [#27](https://github.com/SMSFlow-ZA/whatomate/pull/27) | Mine, unassigned/follow-ups, scoped counts, richer rows, typed views, reviewed bulk actions and server-side discovery |
| Macros and rules | [fork #15](https://github.com/SMSFlow-ZA/whatomate/pull/15), [#20](https://github.com/SMSFlow-ZA/whatomate/pull/20) | Context-bound preflight, visibility, clone-disabled rules, team assignment, ordered actions, snooze and run history |
| Response targets | [fork #18](https://github.com/SMSFlow-ZA/whatomate/pull/18), [#26](https://github.com/SMSFlow-ZA/whatomate/pull/26) | Immutable prospective policies, business calendars, current risk, history/CSV, conditional selection and optional internal notices |
| Capacity and routing | [fork #16](https://github.com/SMSFlow-ZA/whatomate/pull/16), [#23](https://github.com/SMSFlow-ZA/whatomate/pull/23), [#29](https://github.com/SMSFlow-ZA/whatomate/pull/29) | Atomic reservations, overflow, availability/workload, copy-only presets and reviewed routing/assignment pacing |
| Contact and case fields | [fork #17](https://github.com/SMSFlow-ZA/whatomate/pull/17), [#21](https://github.com/SMSFlow-ZA/whatomate/pull/21), [#28](https://github.com/SMSFlow-ZA/whatomate/pull/28) | Typed fields, archived history, conditional resolution requirements, atomic completion and consented guided intake |
| Safe personalisation | [fork #24](https://github.com/SMSFlow-ZA/whatomate/pull/24) | Explicit variables and saved replies, exact recipient/account/content review, safe missing-value handling and durable send identity |
| Workflow integrations | [fork #25](https://github.com/SMSFlow-ZA/whatomate/pull/25) | Operator-approved endpoints, encrypted credentials, bounded HTTPS, declared inputs/outputs and uncertain-outcome reconciliation |
| Advanced queue discovery | [fork #27](https://github.com/SMSFlow-ZA/whatomate/pull/27) | Six stable server-side orders, timezone-aware date ranges, saved discovery and snapshot pagination |
| Guided intake | [fork #28](https://github.com/SMSFlow-ZA/whatomate/pull/28) | Exact prompt/form correlation, explicit consent, encrypted staging, safe handoff and scoped outcome summaries |
| Named routing | [fork #29](https://github.com/SMSFlow-ZA/whatomate/pull/29) | Review-before-apply templates, copied limits, assignment rates and durable receipts |
| Live updates | [fork #30](https://github.com/SMSFlow-ZA/whatomate/pull/30) | Scoped content-free hints, current authorization, draft preservation, fresh authenticated tickets, reconnect/polling recovery |
| Audit investigation | [fork #31](https://github.com/SMSFlow-ZA/whatomate/pull/31) | Scoped filters/detail, truthful legacy labels, redacted diffs, separate export authority and bounded resumable CSV |

## Defaults and migration

Inbox workflows remain an organization opt-in. New rules and intake mappings remain disabled. No package enables automatic replies or customer sending. Response policy edits apply to new cases; existing cases keep their assigned immutable version. Existing routing limits change only after an authorized review/apply operation. Native branding and multi-organization operation are retained.

Legacy form answer storage already supplied by [upstream #664](https://github.com/shridarpatil/whatomate/pull/664) remains intact. Existing native canned placeholders and upstream SSO/organization behavior are retained instead of duplicated. Managed hosting, provisioning, billing and private support/session policy are outside these generic packages.

## Review order and evidence

Follow the base branch shown on each PR. Every package contains deterministic backend/frontend regressions, its relevant native Chromium journey and original synthetic screenshots. The final combined branch additionally exercises the integrated browser matrix and offline encrypted restore/previous-image rollback. Local results are reported separately from hosted checks; an empty or pending hosted check is not a pass.

See each `inbox-*.md` guide in this directory for usage, limits, upgrade behavior and screenshots. No genuine provider credentials or customer data are used in the fixtures.

## Reading the guides

The foundational six capabilities and their reviewed follow-ups are explained in [the native inbox guide](../content/features/inbox.mdx). Additional focused guides cover [capacity](inbox-capacity.md), [personalisation](inbox-personalisation.md), [integrations and recovery](inbox-integrations.md), [conditional policies and internal alerts](inbox-response-policies.md), [queue discovery](inbox-queue-discovery.md), [guided intake](inbox-guided-intake.md), [routing policies](inbox-routing-policies.md), [live updates](inbox-live-updates.md) and [audit investigation](inbox-audit-investigation.md).

Final local stack: **2,681 PostgreSQL/Redis Go race tests pass**, one existing opt-in skip; **473 frontend tests in 67 suites**, types/styles/build and go vet pass; **25 Chromium journeys in 22 specs pass**, no skipped browser journeys or retries. Recovery qualification covers authenticated encrypted archive restore/tamper rejection, unchanged existing grants/data, held outbound work, previous-image rollback and idempotent re-upgrade. Test-only follow-up commits preserve the qualified application code. No production changes or genuine messages are part of this contribution qualification.

## Upstream baseline

Prepared against upstream main `428033e20c6924cfe4166baa914b99127a715a6e`; the latest published release rechecked for this series is `v0.1.1-beta-0.19`. Native Oat controls, organization-scoped sign-in, multi-organization defaults and ordinary WhatsApp Flow answer storage are retained. Existing upstream fixes are not proposed again. Substantial feature drafts are linked from their proposal issues; this series does not imply approval to merge the dependent features into upstream main.
