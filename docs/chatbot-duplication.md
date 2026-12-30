# Duplicate a chatbot flow

In **Chatbot → Conversation Flows**, use **Duplicate flow** beside a flow. The
new flow is named `<original> (Copy)` and starts **inactive**. Review its name,
keywords, channel, graph and completion actions before enabling it. An SMS flow
remains subject to connection permissions, consent and the dispatch emergency
stop when later enabled.

Copies preserve the configuration and graph, including node identifiers and
edges within that graph. They have a new flow identifier and creation/update
actor. Sessions, conversation history and queued messages are not copied. The
source flow is unchanged. Both `flows.chatbot:read` and `flows.chatbot:write`
permissions are required, within the same organization.

API clients can call `POST /api/chatbot/flows/{id}/duplicate` without a body.
The normal authentication and browser CSRF protections apply. The response
contains `id`, `message` and `enabled: false`. Each successful request creates
a separate disabled copy; clients should not automatically retry an ambiguous
response without checking the flow list.

No schema migration or additional service is required.

## Editing and recovery

The list counts authored graph nodes, excluding the start marker. Empty flows
show `0`. Legacy step configurations retain independent step records when
copied. A legacy flow needing graph conversion cannot be overwritten through a
falsely empty builder. The editor waits for saved settings before enabling save
or preview; loading and failure are separate from an empty graph.

Saving does not enable a copy. Use distinct keywords before intentional
activation: current matching uses the first matching active flow, and ordering
between overlapping active flows is not guaranteed. External templates, flows
and integrations remain shared references subject to their existing access
checks; copying never clones those resources or executes their actions.

List requests accept optional `sort` (`name`, `enabled`, `steps_count`,
`created_at`) and `direction` (`asc` or `desc`). Organization-scoped sorting
happens before pagination. Without these parameters, most-recent-first ordering
is preserved. Unsupported sort identifiers are rejected.
