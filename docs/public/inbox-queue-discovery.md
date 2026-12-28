# Queue ordering and date discovery

Use **Chat → Queues → Sort by** to choose priority/longest waiting, newest case, oldest case, latest conversation activity, longest customer wait or the next response deadline. Ordering happens in PostgreSQL before pagination. Filters, queue counts and rows share the same current organization, account and team boundaries.

Open **Filters → Date ranges** to search by entry to the human queue or last conversation activity. Choose a timezone and inclusive From/Through dates. The server converts them to a half-open UTC interval, including daylight-saving boundaries. Conversation activity means customer messages and human replies; notes and delivery receipts do not move that date.

Date edits are drafts until **Apply dates**. Cancel discards date edits while retaining other filters. Clear date ranges removes only dates. Active filter summaries show which dates and timezone were actually applied. Personal or permitted shared views can retain order and dates.

Pagination retains a scoped snapshot and stable cursor. If membership, ownership, filtering definitions or the visible page changes, the interface explains that a refresh is needed. It does not silently combine pages from different snapshots or replace an active bulk review. A failed read preserves useful context and offers Retry.

Legacy API callers that omit discovery settings retain their existing queue and offset behavior. New date ranges and orders are optional; installation applies no saved-view changes or automation defaults.

Local validation: 2,523 Go/race passes and one existing opt-in skip; 413 frontend tests across 57 suites, types, native styles and production build pass. A Chromium journey covers all ordering modes, HTTP compatibility, inclusive dates, saved dates, stale pages, failed/recovered refresh, both themes, mobile overlays, contrast and touch targets. Synthetic screenshots were inspected; the owned fixture was retired. No real messages, provider egress or production changes.

![Queue ordering](images/queue-sort-light-1366.png)
![Date ranges on mobile](images/queue-dates-dark-390.png)
