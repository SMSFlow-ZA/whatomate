# Set up SMSFlow SMS and WhatsApp fallback

This guide applies to the channel-enabled Whatomate release. Ask your hosting
administrator whether that release is available on your instance. SMSFlow SMS
uses your own SMSFlow account and balance. Your Whatomate subscription does not
include SMS credits.

## One-way SMS availability

Your hosting administrator must activate SMS for your workspace before you can
send. An available channel menu or saved credential does not mean dispatch has
been enabled. If a host-level sending hold is active, ask support; do not create
replacement messages to work around it.

**Settings → Channels** shows the host's sending status. While paused, you can
save connection settings or stop pending dispatch, but **Enable dispatch** is
unavailable. If status cannot be checked, enablement stays unavailable until
**Refresh status** succeeds. A saved connection can still be enabled internally
while the host hold prevents sending; the host status takes precedence.

The initial managed pilot supports **outgoing SMS and delivery reports**.
Recipient SMS replies and SMS reply bots remain unavailable until a reply-capable
route has been verified. Do not ask recipients to reply to a one-way SMS, including
"reply STOP". Give them a monitored alternative contact method and ensure reported
opt-outs are recorded before another send. If you cannot reliably maintain those
opt-outs, do not start a campaign.

An existing WhatsApp bot may send a one-way SMS action or use an explicitly
configured SMS fallback. This does not enable an inbound SMS bot or an SMS prompt
that waits for a reply. The **SMS reply bot** control is only shown for a confirmed
inbound route. Saving a one-way connection removes any stale reply-bot binding.

## Connect your account

1. Obtain a dedicated Client ID and Client Secret from your SMSFlow account with
   SMPP integration access. Use a separate credential for each workspace. Keep
   the secret out of chat messages, screenshots and support tickets.
2. Sign in as an administrator and open **Settings → Channels**. If you cannot
   manage connections, ask an administrator for access; agents can send through
   permitted connections without seeing their credentials.
3. Give the connection a recognizable name, enter the Client ID and Client
   secret, and keep **Maximum segments per message** at three to start.
4. Choose **Save connection**. Validation checks your registration and balance
   without sending an SMS. Check the resulting connection state and any action
   needed message before sending. If the secret is incorrect, correct it and
   revalidate the saved connection with its original Client ID. A saved Client
   ID cannot be changed, even if it was mistyped before validation; ask an
   administrator to replace that connection with the correct one. After a
   disabled connection validates successfully, deliberately choose **Enable
   dispatch** when you are ready to send.
5. Check whether it says **Reply-capable route** or **One-way SMS · No inbound route**. One-way
   accounts can send messages. Replies and reply bots require a verified
   reply-capable SMSFlow route; entering a credential alone cannot enable them.

The host controls the trusted SMSFlow endpoint. There is no customer field for
an arbitrary API URL. A host encryption warning requires your hosting
administrator's attention before a connection can be created.

## Send a first message

Use a contact with a valid international phone number and permission to receive
your SMS. A WhatsApp-only contact identifier is insufficient. Select **SMS** and
the intended connection in the inbox, author a plain-text message, confirm
recipient consent, and review the encoding and segment preview before sending.
Use an agreed test recipient for the first send; sending consumes SMSFlow credit.

The preview distinguishes GSM-7 and Unicode. Some GSM characters consume two
units, while emoji can consume more than one Unicode unit. Concatenated messages
have less space per segment: GSM-7 allows 160 units for one segment or 153 per
multipart segment; Unicode allows 70 or 67 UTF-16 units respectively. The final
preview is the useful check, especially after campaign personalization.
Content above the connection's limit is rejected; it is never silently cut off.
Administrators can change the limit from one to ten segments.

SMS campaigns use the same connection, consent and segment controls. Each
recipient's final personalized text must fit the limit. Use a small agreed
recipient group before starting a large campaign.

## Enable fallback deliberately

Fallback starts off. Opt in for the particular inbox message, campaign, bot
action or API request and select its SMS connection. Plain WhatsApp text can be
reused. For a template, image, document, button or other rich message, write a
separate SMS alternative. Include usable text instructions instead of assuming
WhatsApp buttons or media will appear in the SMS.

A supported confirmed recipient-delivery failure can trigger fallback.
Authentication, account configuration, consent/suppression and uncertain
submission errors do not. If you also enable the optional undelivered timeout,
its default is ten minutes. The timeout concerns delivery, not whether someone
has read a message. A delivered-but-unread WhatsApp message does not trigger SMS.

Whatomate keeps WhatsApp and SMS delivery attempts together in the conversation.
Confirmed WhatsApp delivery cancels a fallback that has not been dispatched.
Both messages may arrive if WhatsApp delivers after the SMS was submitted.
Never promise a customer that fallback can recall an already submitted SMS.

The inbox shows **Applies to this message only**. A successful authored send
resets fallback, timeout and consent for the next message. A failed or uncertain
send keeps its draft for review rather than claiming success. Campaign and bot
controls explicitly name their own configured scope.

The SMS version has its own character/segment counter. Write final plain text in
the inbox SMS version: the WhatsApp variable picker and personalisation controls
do not change that separate field. Campaign and bot variables retain their
existing supported resolution and final-recipient validation. A rich message
requires an SMS alternative. Neither previews nor configuration send a message.

Under an SMS host hold, a selected fallback blocks that authored send instead of
silently dropping its SMS policy. Clear fallback explicitly to author an ordinary
WhatsApp-only message, subject to the separate WhatsApp permissions, reply window
and outbound hold. A disabled or unavailable SMS connection cannot be used.

Messages with SMS attempts do not offer a generic WhatsApp retry. Expand
**Delivery attempts** and retain the original message and attempt references for
reconciliation. An unknown outcome must not be investigated by creating another
submission. A host/connection stop prevents pending dispatch; it cannot recall a
carrier-accepted message.

## Understand delivery and account messages

| What you see | What it means and what to do |
| --- | --- |
| Queued or waiting | Work has been saved. Check connection state before creating another message. |
| Submitted | SMSFlow accepted the submission; this is not handset delivery. |
| Delivered | A delivery report confirmed delivery. SMS has no read receipt. |
| Failed | Inspect the recorded reason. Fix the cause before deciding whether a new send is appropriate. |
| Blocked / action needed | A connection, credit, permission or content check prevented completion. Inspect the reason and contact your administrator. Do not assume a new message is safe merely because this one was blocked. |
| Unknown | The submission may have reached the provider. Wait for a delivery report and ask support to reconcile it. Do not create a replacement just because the first response was lost. |
| Low balance | Review or top up your SMSFlow account. The displayed unit is the provider's credits or currency; it is not an estimated Whatomate charge. |
| Action needed / polling failure | Reports or account checks may be delayed. Already submitted messages are retained. Ask an administrator to check the connection rather than resending. |

Delivery reports are normally polled every 30 seconds, with backoff during
failures. This interval is not a delivery-time guarantee. An SMS reply does not
open or extend WhatsApp's separate 24-hour messaging window.

## Stop messages, manage opt-outs and rotate access

In **Settings → Channels**, **Stop pending SMS dispatch** cancels unclaimed
queued work and pending SMS bot jobs for that connection. It cannot recall an
SMS already being submitted or accepted. Enabling dispatch later does not
restore cancelled messages. Review a stopped campaign before starting new work.

Respect opt-outs on every sending workflow. On a verified two-way connection,
STOP replies suppress further SMS. A one-way connection cannot receive an
unsubscribe reply; give recipients an appropriate alternative contact method
and record opt-outs before sending again. Only promise reply support when the
connection reports that it is available.

To rotate credentials, choose **Edit / rotate credentials**. Leaving both
credential fields empty retains the stored values. Editing retains the same
Client ID and registered SMSFlow account; it can replace the secret, not switch
the connection to a different Client ID. If a newly issued credential has a
different Client ID, ask your administrator to arrange a replacement connection
and reconcile pending work first. Do not use rotation to transfer a connection
to another customer. Coordinate validation and revocation with the administrator;
uncertain sends must not be copied into the replacement as new messages.

For support, provide the workspace, connection name, logical message ID,
approximate send time and visible status/error. Share recipient information
only through your private support channel. Never include the Client Secret or
an access token. See the [technical channel reference](channels.md) for API
retry identifiers and integration details.

## Connection editing and message checks

Existing credential values are never shown. Leave both credential inputs empty
to keep them; enter both replacements to rotate. Partial replacements are
blocked. Rotation must retain the same registered account and connection.
Saving or validating does not send a message or enable dispatch.

Balances and low-balance thresholds use the provider's reported units without
conversion. The installed SMPP adapter reports prepaid units as `credits` and
postpaid values as their reported unit. Do not assume one unit equals one SMS
segment or a ZAR price; subscription billing is separate.

The composer starts on WhatsApp with fallback and consent unchecked. Select SMS
explicitly, select an enabled connection and confirm consent. Character count
is separate from GSM-7 septets or UTF-16 units. The segment preview uses the
server's encoder, including extension characters and emoji; a blank SMS shows
zero segments. Messages above the connection limit are rejected, never cut.

Plain-text saved replies put their resolved text into the SMS composer for
segment review before sending. Rich saved replies, templates, media and inbox
macros are unavailable as direct SMS actions. A new contact or account context
clears channel selection and consent.

Expand **Delivery attempts** in a message to see its separate channel outcomes
and connection reference. Submitted is not delivered. Unknown means the outcome
is unconfirmed: wait for the delivery report instead of blindly resending.
Delivered SMS has no read receipt. One-way routes do not receive replies or
support reply bots; that requires a separately verified inbound route.
