# Runtime workspace branding

Administrators with `settings.branding:write` can change the application display name, primary accent, logo and browser icon in **Settings → Branding**. Branding changes appearance; organization names, WhatsApp business profiles, authentication providers and billing settings have their own controls.

## Edit and preview

1. Enter a display name of 1–80 characters and a six-digit hexadecimal accent such as `#6750A4`.
2. Optionally choose a PNG/JPEG logo (up to 2 MiB) and browser icon (up to 512 KiB). Both must be no larger than 2048 × 2048 pixels. Transparent logos and square browser icons work best.
3. Inspect the light and dark previews. These show unsaved edits only; other screens and users continue to see published branding.
4. Select **Save branding**. Successful publication updates the current session, browser title and icon without restarting the application. Other sessions receive changes on their next page load.

Choosing **Use the default logo/favicon** replaces only that asset. **Reset to defaults** asks for confirmation, restores all four branding settings, and removes uploaded branding assets. The default identity is deployment-specific; unmanaged installations retain Whatomate defaults. The license and source links remain visible.

## Recovery and permissions

- Invalid fields and files show an explanation beside the affected control. No silent truncation or conversion of unsupported files occurs. The server decodes accepted images and normalizes them to PNG.
- Unsaved changes are protected when navigating away. Discarding a draft does not change published branding.
- If another administrator saves first, the stale editor is retained with a reload action. Reload deliberately discards local edits before showing the latest version.
- Storage rejection retains the draft and previously published assets. Free space or choose a smaller image before trying again.
- If a save/reset outcome cannot be confirmed, reload to reconcile the published state before another attempt. A failed metadata refresh retains the last known identity, or the deployment's public defaults on a fresh page.
- Ordinary staff cannot save or reset branding. Public display metadata is available before sign-in and contains no credentials, user records or internal settings. A preview never grants additional access.

Primary control text and link variants adjust for contrast. Error, warning and success colors retain their meaning. Theme preferences remain independent.

## API compatibility

`GET /api/branding` adds an opaque `revision` state fingerprint to the existing public display metadata. Treat it as a token, not a sequence number or audit history. Identical branding states can have identical tokens.

New editors send this value as multipart `expected_revision` on `PUT /api/branding` and as `If-Match` on `DELETE /api/branding`. The check occurs within the serialized storage/database commit. A stale token returns HTTP 409 with error code `branding_conflict`; existing files and settings remain intact. Malformed tokens return HTTP 400. Legacy callers omitting the token retain their previous behavior.

The HTML bootstrap contains only public deployment defaults. Each frontend handler holds its own bootstrap; one managed instance's settings cannot alter another handler's defaults. Uploaded assets use content-derived URLs so replacements receive a new cache key.

## Release checks

Run the branding handler race tests, frontend store/editor tests and `e2e/tests/settings/branding-review.spec.ts` against an isolated, outbound-held workspace. Verify both themes, mobile/desktop layouts, keyboard focus after reset cancellation, inline validation, file replacement/removal, stale editors, public login, permissions and metadata recovery. Preserve existing organization/account configuration and compare the restored defaults before cleanup. Never use customer messages to test branding.
