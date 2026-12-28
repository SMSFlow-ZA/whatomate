# Conditional response policies, calendars and staff alerts

Open **Settings → Inbox response targets**, choose an inbox, then select **Conditional policies**. Create named policies for particular teams, priorities or custom-field values. The first enabled matching policy wins. Restrictions on the inbox and team always apply, including when the conditions use Any.

Use a case preview to see which policy would match. Preview does not change that case or reserve a policy. A case receives an immutable policy version when it enters the human inbox. Editing, ordering or archiving policies changes future cases only. Existing cases retain their assigned version; reconstructed older records remain labelled legacy.

Targets can use elapsed time or working time in an explicit timezone. Configure weekly shifts and date exceptions for closures or replacement working hours. Deadline details include local calendar dates and working time. Waiting for customer pauses resolution only; another unanswered message does not restart the first or next reply clock.

Under **Internal notifications**, choose eligible staff and the at-risk or breach crossings to observe. Notifications start disabled and appear inside Whatomate. They send no customer message or email, change no assignment and move no deadline. Activation does not backfill older crossings. Recipient changes do not replay an already recorded crossing.

Agents can open **Response alerts** from the inbox. Supervisors can also open it from **Agent analytics → Live inbox**. Lists, counts, case links, observation history and acknowledgements remain subject to current organization, account and case permissions. Losing access removes private results; failed lookups show a retry rather than a misleading empty list.

## Upgrade and recovery

Migrations add policy definitions, immutable selections and durable notice records. Existing inbox behavior remains opt-in. Keep automation and outbound work held during restoration until pending work is reconciled. Restoring notices is not permission to send or to replay old threshold crossings.

## Validation

Local PostgreSQL/Redis Go race suite: 2,503 passing tests and one existing opt-in skip. Native frontend type checks, 380 tests across 51 suites, style checks and production build pass. Three Chromium journeys verify policy selection, revision conflicts, calendars, previews, internal alerts, restricted agents, recoverable lookups, both themes and desktop/mobile layouts. Mobile touch targets and rendered text contrast are measured. Test providers have no external egress; no production settings or messages were changed.

![Conditional policy editor](images/response-policy-editor-light-1366.png)
![Internal notifications on mobile](images/internal-notification-settings-dark-390.png)
