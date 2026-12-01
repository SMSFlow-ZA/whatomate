# Importing an initial administrator password verifier

Trusted deployments may set `WHATOMATE_DEFAULT_ADMIN__PASSWORD_HASH` instead of
providing the initial owner's plaintext password. This is a startup-only option,
not a public account-management API. Store it as a credential, never in a public
configuration, log, command-line argument or source file.

The accepted representation is `$identity-v3$` followed by an ASP.NET Identity V3
Base64 verifier: format byte 1, HMAC-SHA512 PRF 2, 100,000–600,000 iterations,
16-byte salt and 32-byte subkey. Other formats and unbounded costs are rejected.
Verification uses constant-time subkey comparison. Existing bcrypt users and the
normal password-creation/change paths retain their existing behaviour. Imported
passwords are verified without bcrypt's 72-byte generation limit or truncation.
Sign-in verifies the stored credential without reapplying a different minimum
length policy. This also accepts Unicode passwords whose original creation
policy counted UTF-16 code units. Creation/change validation remains unchanged.

This creates a missing initial administrator only. Restarting, restoring or
reapplying bootstrap configuration does not replace an existing user's password.
Ordinary password reset and session-revocation behaviour still applies. A password
changed in an external account system is not synchronized automatically.

Managed support is provisioned independently. Readiness and configuration checks
must use that separate identity, rather than retaining an owner's plaintext
password. Compose deployments must use raw environment-file loading so `$`
characters in verifiers are not expanded. Keep the configuration private even
though the stored value is a one-way verifier.

Release checks cover valid/invalid imports, incorrect passwords, long UTF-8
passwords, bounded KDF parameters, native login, initial creation and preservation
of a changed password after application recreation. No billing or messaging
behaviour is changed.

The customer-baseline build uses `docker/Dockerfile.managed-bootstrap`. It keeps
the accepted application baseline and reuses the separately accepted native
runtime. Security updates pin DTLS v3.1.13 (GHSA-7c2r-jhm9-43vf), x/net v0.62.0,
and the first x/crypto revision removing the unmaintained OpenPGP packages listed
in GO-2026-5932. Run `scripts/test_bootstrap_runtime.sh` inside the built image,
alongside fresh image/Go scans and the PostgreSQL/Redis regression suite.
Use `scripts/bootstrap-release-security-policy.json` for this image: it has no
high, critical or unknown advisory exceptions. It does not extend the historical
Debian runtime's expired residual-risk review.
