# Guided intake for human inbox cases

Guided intake saves agreed customer answers into contact or case fields at a human handoff. It extends the existing chatbot prompts, reply buttons and WhatsApp forms; ordinary form answer storage stays intact.

## Set it up

1. Open **Settings → Custom fields → Guided intake**.
2. Create a mapping with a name, description, explicit consent answer and 1–20 unique input/field pairs. Choose active fields you can edit.
3. Save and review the mapping. New mappings are **disabled**.
4. Enable only the reviewed mapping, then select it on the intended chatbot step. Collection still requires a boolean consent answer set to true by that customer's interaction.

Prompt/button replies must quote their original message; form answers must carry the matching flow token. Mapping and field revisions are checked again at human handoff. Missing, false or text consent grants no permission. Empty answers do not erase existing data; zero and No remain valid values.

## Recovery and limits

Staging is encrypted and expires. Duplicate replies, restarted workers and reused contacts across accounts do not broaden routing. An answer cannot overwrite a newer manual edit or clear. Archived or changed destinations are reported rather than silently remapped. Imported history is not treated as a fresh answer. Creating a mapping sends no message and enables no bot.

## Upgrade and review

This additive package preserves existing form behavior, field values and default multi-organization operation. It adds optional mapping/staging/binding records and short-lived cleanup through the existing worker. No infrastructure or entitlement is required.

Local PostgreSQL/Redis Go race suite: **2,569 passes**, one existing opt-in skip. Frontend types, **428 tests in 59 suites**, native styles and build pass. Chromium verifies disabled-by-default saving, exact destination selection, unsaved-edit protection, unchanged send controls, both themes and desktop/mobile contrast/layout. Backend regressions cover consent, quoted-prompt/flow correlation, duplicate/reordered answers, field revisions, cross-account boundaries, encryption, expiry and handoff. All examples are synthetic; no customer messages were sent.

![Mapping editor](images/guided-intake-editor-light-1366.png)
![Mobile mapping editor](images/guided-intake-editor-dark-390.png)
