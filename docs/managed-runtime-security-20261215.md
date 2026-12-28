# Managed runtime security maintenance

This release retains the existing customer managed-onboarding implementation and
upstream baseline. It introduces no feature, schema or permission change.

- Build the application with Go 1.26.12 for standard-library security fixes.
- Update Pion DTLS v3 to 3.1.14 and `golang.org/x/net` to 0.64.0 for their
  published security fixes. Retain required compatible indirect versions in
  `go.mod` and `go.sum`.
- Apply distribution security updates to the existing Alpine runtime while
  retaining the separately reviewed native media stack and licence notices.
- Require fresh image/secret and Go binary scans, the serialized PostgreSQL/Redis
  regression suite, and baseline upgrade/encrypted-restore/rollback acceptance
  on the exact final source/image pair before deployment.

References: [Go HTTP form parsing](https://pkg.go.dev/vuln/GO-2026-7037),
[Go hostname processing](https://pkg.go.dev/vuln/GO-2026-7051), and
[Pion DTLS advisories](https://github.com/pion/dtls/security/advisories).

Retain the prior image and corresponding source for rollback. Existing hosted
instances are not automatically upgraded by this source change.
