# Workflow integrations and recovery

An operator first registers an approved HTTPS destination under `inbox_automation.integration_endpoints`. Each entry has a unique key, name, exact URL and method, and may restrict its organization. Retry requires an explicit provider idempotency header and retention guarantee; leave these unset when the provider cannot guarantee safe repetition. Host integration dispatch defaults off.

In Settings → Inbox workflows → Integrations, authorized administrators define named inputs, authentication and optional output fields. Credentials are encrypted and write-only. New definitions start disabled. Changing a destination or authentication mode requires a replacement credential rather than forwarding an old secret to another service.

Add an Integration action to a macro or rule, then review its destination, inputs and intended field updates. The preview makes no external request. Execution rechecks current rights, case identity, definitions and values. Rule replies remain independently controlled and disabled by default.

History distinguishes requested, submitted, uncertain, completed, output-applied and stopped work. A timeout does not prove that an external operation failed. Investigate it first. Recording a provider finding does not automatically apply returned values or resume the workflow; each step has its own current-state review.

Use reason-recorded recovery controls for the exact operation. Keep secrets, raw payloads and secret URLs out of investigation notes. If an acknowledgement is lost, replay the same decision identity. Stop remaining actions to prevent future steps; it cannot retract already accepted work or erase uncertainty.

After restoring a backup, keep integration dispatch held until pending/submitting/unknown operations are reconciled with the provider. Never assume a restored pending row means the provider did not receive it.

![Settings](images/integration-editor-light-1366.png)
![Mobile cancellation](images/integration-cancel-review-dark-390.png)
