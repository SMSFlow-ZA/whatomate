# Scoped live inbox updates

Queues, case controls, fields, workload and response-target panels can refresh when their underlying records change. A notification is a hint to fetch the normal scoped API; it contains no message text, field value, token or customer profile.

**Live updates** means the current view is subscribed. **Changes waiting** means an update is held while an agent has an unfinished edit, selection or review. Save or cancel that work before applying the waiting refresh. Access loss clears private data; a former assignment does not keep granting access.

## Recovery and authentication

The existing PostgreSQL and WebSocket services are reused. The native 30-second WebSocket ticket keeps its expiry checks: each live-watch renewal first obtains a fresh signed ticket through the authenticated HTTP session. Renewal cannot change the socket's user or organization. Expired, invalid or mismatched tickets are rejected. Atomic claim handoff keeps concurrent delivery checks consistent. Hidden views unsubscribe; polling and manual retry remain available.

Going offline immediately changes the status and closes the stale socket. Reconnection fetches current data through the same permission-scoped APIs. Drafts are not silently replaced. A restarted listener, dropped event, epoch change or reordered hint requests a fresh snapshot rather than trusting missing history. Notifications do not trigger bots, rules or customer messages.

## Upgrade and review

Additive revision resources and transactional database triggers cover existing writers. One bounded PostgreSQL listener runs in each HTTP process. The normal message protocol and multi-organization defaults remain. No new container, provider, paid service or entitlement is required.

Validation: **2,615 PostgreSQL/Redis Go race tests pass**, with one existing opt-in skip. Frontend types, **461 tests in 63 suites**, native styles and build pass. Native Chromium verifies a genuine WebSocket peer update before the polling interval, preserved unfinished fields, fresh authentication beyond the original 30-second ticket, immediate offline status, reconnect, both themes and desktop/mobile layout/contrast. A combined native check also verifies scoped intake reads alongside this view. Fixtures are synthetic and sending-held; no provider egress or production changes.

![Draft preserved while an update waits](images/inbox-live-draft-light-1366.png)
![Mobile changes waiting](images/inbox-live-draft-dark-390.png)

## Combined qualification

The completed native contribution stack passes all **25 Chromium journeys across 22 inbox specs**, with no skipped journeys or retries. The stack includes the lifecycle, queue, macro, response-target, capacity, field, personalisation, integration, intake, routing, live-update and audit packages. Each earlier package retains its own scoped validation; this combined result verifies their integration. Tests use synthetic data and held dispatch.
