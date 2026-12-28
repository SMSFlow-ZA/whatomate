# Read-only conversation and template access

Roles with `chat:read` can inspect the conversations they are already allowed to
access without receiving reply, reaction, retry, attachment or saved-reply tools.
A short read-only explanation replaces the composer. Notes remain readable;
creating, editing and removing notes require `chat:write`, even for their author.
Live incoming updates remain visible, but read-only viewers do not automatically
request provider read receipts. Opening a conversation also preserves its unread
state unless the viewer has `chat:write`. Account, organization and assigned-contact
boundaries continue to be enforced by the API.

Template readers can search, filter, open a template and inspect its content and
preview. Template details use readable text rather than a disabled editing form.
Create/edit/publish requires `templates:write`; synchronization and deletion use
their separate `templates:sync` and `templates:delete` permissions. Empty lists
explain that an administrator must create or sync templates. Direct navigation to
`/templates/new` does not expose a creation form to a reader.

Calls, assignment, transfer and custom-action controls follow their existing
resource permissions. This change creates no new role, permission or entitlement.
It changes neither the authentication mechanism nor the API's deny-by-default
policy. UI hiding is guidance; the server remains the security boundary.

Permissions are reactive. Removing write access hides controls, dismisses pending
write confirmations and prevents the guarded action handlers from submitting.
After a server-side role change, the client must receive its refreshed user data
before it can reflect that change. The API checks current permissions regardless.
An already accepted request is not cancelled by subsequently hiding its control.

Mobile page headers grow with wrapped titles and breadcrumbs, and the conversation
notice leaves space for the source link. The existing theme and source notices
are preserved. Wide template columns scroll within their table instead of
stretching the surrounding notice and filters beyond a mobile viewport.

## Verification

`ReadOnlyInterface.spec.ts` covers restricted readers, permitted editors, mixed
sync/write permissions, direct creation URLs, note authorship, and permission
revocation. WebSocket tests cover incoming updates with and without read-receipt
permission. PostgreSQL-backed `TestReadOnlyInterfaceAPIBoundaries` checks read
access and forbidden write routes, including separate sync and delete grants.
Use synthetic data and held/fake providers for interactive acceptance. A reader
must see only its assigned/scoped records, with no write request from inspection.
