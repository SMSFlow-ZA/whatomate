# Custom chatbot AI connections

Workspace operators approve exact HTTPS endpoints before administrators can add
Microsoft Foundry deployments or compatible model gateways. This extension does
not host models, enable inbox assistance, embeddings or tools. Local-only
profiles require an approved gateway and local-only inference.

## Configure, test, assign, enable

In **Settings → Chatbot → AI**, keep these separate steps in mind:

1. Add a connection using an approved endpoint, a recognizable name, its model or
   deployment name, and an API key or gateway token. Saved credentials remain
   write-only. Incomplete forms cannot be saved.
2. Save the connection. This does not test it, change an assignment or enable
   chatbot responses. Check the list before repeating a save whose outcome is
   uncertain. Credentials are cleared from the form after a save attempt.
3. Choose **Test connection**. Only a fixed synthetic prompt is sent. The result
   reports a safe category and measured response time. It sends no WhatsApp
   message and uses no customer conversation. **Ready** qualifies the exact
   current configuration, not permanent provider availability. A failed explicit
   test removes the previous qualification.
4. Select **Organization default** or a specific WhatsApp account under
   **Chatbot assignment**. An account-specific assignment overrides the default;
   **Inherit organization default** removes that override. The organization
   default can use the existing built-in AI settings.
5. Review the destination and data disclosure, deliberately select any optional
   history/context and acknowledge the sharing. Changing the connection, scope
   or data choices clears the acknowledgement. Save the assignment separately.
6. Enable and save **AI Responses** separately when authorized. Neither testing
   nor assigning a connection enables AI-generated chatbot responses.

## Data and credentials

Custom calls include the current chatbot input or authored AI Response step
prompt, plus configured system instructions. Optional history includes the
bounded, relevant session history. Optional existing AI context can include
configured API results. Both options start off for a newly selected connection.
The administrator acknowledgement does not replace applicable consent, privacy
or data-processing obligations.

Rotate an assigned credential by adding and testing a replacement connection,
then switching assignments. Assigned connections cannot be edited or deleted.
Disabling keeps their assignments, stops their inference use and follows each
chatbot's existing failure path; it never selects a different model. Enable and
test again before use. Changes to endpoint, model, credential or enabled state
invalidate the previous test. A connection with changed endpoint approval must
also be requalified. Changing endpoints requires an appropriate new credential.

Requests retain the 30-second deadline, bounded payloads, per-connection and
instance concurrency limits, exact endpoint policy, DNS/TLS checks and no
cross-model retries. Provider errors use the existing fallback message or AI
Response failure edge. Logs contain safe status, latency and available usage
counts, not prompts, model replies or credentials.

## Assignment API approval

Custom `PUT /api/chatbot/ai-connections/assignment` requests require
`data_sharing_acknowledged: true` and `connection_revision` matching the profile
returned by the list endpoint. Revision validation and assignment share the
connection lock. Missing approval returns `ai_data_approval_required`; a changed
revision returns `ai_connection_changed`. Refresh, review the current disclosure
and requalify before submitting new approval. Restoring built-in/inherited
settings uses the nil connection UUID and does not require custom approval.
Existing saved assignments are retained; no data migration is required.

Connection management, tests and assignment writes require the existing chatbot
settings permissions. The interface distinguishes unavailable access, failed
lookups, empty lists and failed operations. Refreshing a list does not authorize
an external inference request.
