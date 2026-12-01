# Optional managed WhatsApp connector (experimental)

This connector lets a hosting operator coordinate account setup without placing
its shared Meta application secret in customer instances. It is disabled by
default. Ordinary manual connections remain supported.

This branch is under development. Do not enable it for customers until the
coordinator, import processing, recovery and genuine Meta acceptance are complete.

## Recovery send hold

The optional host setting `app.outbound_hold` (environment:
`WHATOMATE_APP__OUTBOUND_HOLD=true`) defaults to false. A restored server must
set it before starting the application or a campaign worker. The hold rejects
new sends before message records or media uploads, prevents the campaign worker
from reading/acknowledging Redis jobs, stops SMS dispatch and inbox workflow
sends, and rejects mutating requests through the shared WhatsApp client. It does
not erase jobs or change them to failed/completed. Read-only checks remain
available. It is independent of managed ingress and per-connection holds.

The compiled `capabilities` probe reports `outbound_hold_protocol: 1`. The ready
response and signed connector identity report the actual `outbound_held` setting.
While held, signed identity also reports campaign stream `pending` and `lag`
counts. Missing Redis, unknown lag or a failed lookup returns an unavailable
response, never an invented zero. Already acknowledged stream history can remain.

Keep the hold after reopening the UI. Reconcile database and Redis jobs, provider
outcomes and restored one-time operations before an operator deliberately changes
the setting and restarts processes. Do not clear pending work or reset a consumer
cursor just to qualify a recovery. Existing deployments that do not opt into this
setting retain their sending behavior.

## Authentication boundary

The operator enrolls an exact instance UUID and organization UUID, an HTTPS portal
origin and a separate 32-byte random connector key encoded as lowercase hex.
Customer credentials remain encrypted using the instance encryption key.

Service routes are exact, POST-only paths:

- `/api/managed-whatsapp/identity`
- `/api/managed-whatsapp/configure`
- `/api/managed-whatsapp/events`
- `/api/managed-whatsapp/status`

These routes do not use browser sessions or API keys. Each requires
`X-Managed-Request-ID`, `X-Managed-Timestamp` and `X-Managed-Signature`. Sign the
following UTF-8 text with HMAC-SHA256 and the decoded connector key:

```text
managed-whatsapp-v1
POST
/api/managed-whatsapp/events
<canonical-request-uuid>
<unix-seconds>
<lowercase-sha256-of-exact-request-body>
```

The signature header is `v1=<lowercase-hex-hmac>`. There is no trailing newline.
Requests must fall within five minutes of the instance clock. A stable receipt
UUID and identical body are retained on event retries. Reusing a receipt UUID for
a different body is rejected. Transport authentication does not replace
organization, connection, revision or selected-phone checks.

Configuration changes serialize against the organization and connection. They
cannot replace a manually configured account or move an existing binding to a
different organization, phone or Meta app. Repeating the same revision is valid
only with the same payload. Number quotas remain enforced by the existing plan
guard. Existing incoming and outgoing default selections are preserved.

## Durable ingress and import boundary

The coordinator verifies the original Meta signature before splitting and routing
events. It forwards a versioned, signed envelope containing the exact destination
instance, organization, connection revision and scoped payload bytes. The instance
validates these again and acknowledges only after encrypted receipt persistence.

Per-connection database locks serialize processing across workers and survive a
short claim transaction. Failed or uncertain work retains its receipt identity.
Installed managed accounts cannot be reached through the ordinary webhook route,
including when the optional connector is later disabled.

Historical imports and phone-app echoes use an archive path. They do not invoke
incoming chatbot processing, inbox automation, SMS fallback or the WhatsApp
service-window update path. Consent and storage limits still apply. Historical
messages retain their original timestamp and provider identifier.

A history-sharing refusal is checked before any chunk or supplemental media is
written. Later asset callbacks cannot bypass the recorded refusal. A media
callback received before its placeholder remains queued for reconciliation;
storage exhaustion also retains the receipt and placeholder for safe retry.
Filling a placeholder preserves the original delivery evidence when the asset
callback omits it, including pending/error states. Duplicate callbacks do not
download or store a second asset. Credential replacement uses the same scoped
binding; disconnect holds accepted work without erasing message history, and
reconnect does not silently release held receipts.

The signed status operation reports scoped receipt outcomes, pending/held counts,
provider import progress and genuine inbound/delivery checks. A transport ACK or
100% provider progress is not proof that every history item was imported. Items
without a supported phone identity produce a partial checkpoint with a skipped
count; the encrypted source receipt remains available for restricted recovery.
Contact/history imports and app echoes are excluded from delivery acceptance.

Live managed messages validate Meta's original timestamp before dispatch. Their
stored message time and reply-window clock use that time, not the later receipt
time. Out-of-order delivery cannot move a newer contact clock backward, and a
delayed callback does not open a fresh 24-hour window. Invalid or implausibly
future timestamps remain unprocessed for reconciliation.

Operational diagnostics omit message and reply text, profile names, form
responses, raw payloads, expanded URLs and verification tokens. Reused chatbot
and Meta-client paths log bounded error categories, identifiers and counts;
restricted conversation/session records retain their normal product content.
Delivery updates are scoped to the verified account. Reactions additionally
require the participating contact; suffix matching treats wildcard characters
literally. An ambiguous legacy status identifier is not resolved by choosing
the first matching message.

Managed account credentials, registration and deletion stay with the coordinator.
Workspace administrators may retain their normal default-number, read-receipt
and calling preferences without rewriting centrally installed credentials.

## Workspace entry and recovery

An account administrator can request `/api/accounts/managed-connect`. This returns
a signed, three-minute handoff to the configured operator portal. The handoff
does not grant portal ownership: the portal must require sign-in, independently
verify workspace ownership and consume the nonce once.

Restore the instance encryption key with its encrypted credentials and receipts.
Keep `[managed_whatsapp].hold = true` during recovery. The coordinator must also
hold registration, one-time synchronization and event dispatch until receipt and
provider outcomes have been reconciled. Do not replay completed messages or
one-time provider requests merely because a worker was restarted.

The public readiness response advertises `managed_whatsapp_protocol: 1`; it never
returns credentials or a handoff. This capability signal is not proof of a
configured or delivered WhatsApp connection.

The offline `whatomate capabilities` command reports only the application name,
compiled source revision and supported connector protocol. It does not load
configuration or connect to a service. Deployment tooling should run this probe
without network access or instance mounts before replacing an enrolled image,
and reject an unsupported protocol or source mismatch. The probe is a
compatibility gate, not a substitute for migration and messaging acceptance.

`docker/Dockerfile.managed-app-only` replaces only the application binary and
embedded frontend on an explicitly supplied, digest-pinned native runtime. Build
it with `RUNTIME_IMAGE` and the corresponding 40-character `VCS_REF`. Both the
runtime and resulting image still require fresh security and recovery checks.
An older binary without the connector must not receive public webhook traffic
for an enrolled database, even when application dispatch is held.
