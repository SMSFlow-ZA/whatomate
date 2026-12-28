# Named routing policies

A routing policy is a reusable template for a team's assignment strategy, active-case limit and assignment pace. It is copied into a selected inbox/team/agent configuration. Editing the template never silently updates already applied settings.

## Review and apply

Open **Settings → Teams → a team**, choose its WhatsApp inbox under **Inbox workload**, then review **Routing policy**. Choose a template and the affected agents. **Review changes** shows the precise inbox, team, agent limits, assignment strategy and any exclusions. Only **Apply reviewed settings** makes changes. A review expires after five minutes and is checked again for access, membership and configuration changes.

Zero active-case limit means **Unlimited**. A rate limits new assignments in its authored time window; the interface shows usage and when a limit resumes. Availability alone does not grant assignment rights. Capacity and account access are checked atomically at each assignment. Full or unavailable teams leave work visibly unassigned, ordered by priority and longest waiting.

Create or archive templates separately. A saved template enables no bot, rule or customer reply. Supervisors retain the existing explicit, reason-recorded override where authorized. If application has an uncertain outcome, retry its recorded identity instead of inventing a new operation.

## Compatibility and validation

Additive policy, configuration, assignment-rate and receipt records preserve existing team strategies and limits until explicitly applied. Existing writers participate in receipt capture through a database trigger. Multi-organization operation and current permissions remain.

Local PostgreSQL/Redis Go race suite: **2,584 passes**, one existing opt-in skip. Frontend types, **439 tests in 60 suites**, styles and build pass. Chromium native desktop/mobile in both themes verifies the mounted team control, no changes before confirmation, the reviewed copied limits and unchanged automation controls. Backend tests cover concurrent capacity, fairness, fresh authority, application identity and uncertain retries. All data is synthetic; no customer messages or production changes.

![Review before applying](images/routing-policy-review-light-1366.png)
![Mobile routing review](images/routing-policy-review-dark-390.png)
