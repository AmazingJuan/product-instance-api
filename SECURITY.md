# Security policy

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through
[GitHub security advisories](https://github.com/AmazingJuan/product-instance-api/security/advisories/new)
with steps to reproduce and the affected commit. You will get an acknowledgement within a few days.

## What is in place

- JWT Bearer auth locked to `HS256`; the current user and role are read from Postgres on every
  request, so revoked roles and deleted accounts take effect immediately.
- Public signup always creates a `CUSTOMER`; admins are provisioned only from environment variables.
- bcrypt (cost 12) with a constant-cost dummy comparison for unknown emails.
- Global validation rejects unexpected fields; request bodies are size-capped.
- `helmet` headers, rate limiting (stricter on `/auth/login` and `/auth/register`), and a global
  exception filter that never leaks SQL details.
- Database TLS always verifies server certificates; placeholder secrets are rejected in production.
- The container runs as a non-root user. CI runs `npm audit` and a Docker build, and Dependabot keeps
  dependencies, actions and the base image up to date.

Only the latest commit on `main` is supported.
