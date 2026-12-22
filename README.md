# Product Instance Management API

[![CI](https://github.com/AmazingJuan/product-instance-api/actions/workflows/ci.yml/badge.svg)](https://github.com/AmazingJuan/product-instance-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![NestJS 11](https://img.shields.io/badge/NestJS-11-e0234e?logo=nestjs&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169e1?logo=postgresql&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

Standalone NestJS + PostgreSQL API for registering and deactivating product instances, with role-based access control, configurable limits, and safe handling for concurrent requests.

**Why it exists:** a small, production-minded reference for licence-style "instance slots": users register
product instances up to a limit, and the limit holds even when requests race each other. It is meant to be
read, run and adapted.

## Try it in two minutes

```bash
git clone https://github.com/AmazingJuan/product-instance-api.git && cd product-instance-api
cp .env.example .env     # set POSTGRES_PASSWORD and JWT_SECRET (openssl rand -base64 48)
docker compose up --build
```

```bash
# 1. Create a user; the response contains an `accessToken` (JWT)
TOKEN=$(curl -s -X POST localhost:3000/api/v1/auth/register -H 'Content-Type: application/json' \
        -d '{"email":"alice@example.com","password":"StrongPass123!"}' | jq -r .accessToken)

# 2. Register an instance (counts against the user's limit)
curl -s -X POST localhost:3000/api/v1/instances -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"productId":"skyblock-core","instanceKey":"srv-eu-west-01"}'
```

Interactive API docs are served at `http://localhost:3000/docs`.

## Architecture

The app is split into a few small NestJS modules:

- `auth`: signup, login, JWT Bearer guard, `RolesGuard`, optional admin bootstrap on startup, and `/auth/me` to check current usage and limit.
- `users`: user model (`CUSTOMER` and `ADMIN` roles), per-user `instance_limit` overrides, and admin endpoint to update limits.
- `instances`: registering, listing (paginated), fetching, and deactivating product instances (owned via `owner_id -> users.id`). Owners deactivate their own instances; admins can deactivate any.
- `database`: TypeORM migrations (`synchronize: false`) applied by a lock-protected runner, Postgres constraints, verified TLS, connection pooling, and lock/statement timeouts.
- `health`: `/health` (readiness, checks the DB) and `/health/live` (liveness, no DB).

### Roles and permissions

- `CUSTOMER` (default on public signup): can register instances up to their limit, list and view their own instances, and deactivate their own instances. Cannot touch other users' instances or change limits.
- `ADMIN` (provisioned via `ADMIN_EMAIL` and `ADMIN_PASSWORD` env vars, never via public signup): can list and inspect instances across all users, deactivate any active instance, and configure per-user instance limits.

### How concurrency, duplicates, and limits work

- **Per-owner row locks:** Registering an instance runs inside a transaction that locks the owner row in `users` with `SELECT ... FOR UPDATE`. Concurrent requests for the same user wait their turn so they can't slip past the limit, while different users don't block each other.
- **Partial unique index:** `uq_product_instances_active_key` covers `(owner_id, product_id, instance_key) WHERE status = 'ACTIVE'`. Duplicate active registrations return `409 Conflict`. Once an instance is deactivated, the key opens back up while the old record is kept for history.
- **Deactivation audit and anti-cycling cooldown:** `deactivated_by_id` records who deactivated each instance (owner or admin). To stop licence sharing by rapidly deactivating and re-registering, set `SELF_DEACTIVATION_COOLDOWN_SECONDS`: a slot freed by the owner keeps counting toward their limit until the cooldown ends. Admin deactivations free the slot right away. The default `0` turns the cooldown off.
- **Safe deactivation:** Deactivating locks the instance row (`FOR UPDATE`) and returns `409 Conflict` if it's already deactivated.
- **Configurable limits:** Set `DEFAULT_INSTANCE_LIMIT` in the environment, or override it per user via `PATCH /api/v1/users/:id/limit` (admin only).
- **Database constraints:** Postgres `CHECK` constraints make sure limits are positive, keys aren't empty, and `status` always matches `deactivated_at` (`ACTIVE` has `deactivated_at IS NULL`, `DEACTIVATED` has a timestamp).

## Security decisions

- **Auth, roles, and passwords:** JWT Bearer auth locked to `HS256` with issuer checks. `JwtAuthGuard` reads the current user and role from Postgres on each request, so role revocations or deleted accounts take effect right away instead of waiting for token expiry. Public signup always assigns `CUSTOMER` and rejects extra fields like `role`. Passwords use `bcryptjs` (cost 12) and are capped at 72 bytes, bcrypt's input limit, so nothing gets silently truncated. `password_hash` has `select: false`. For unknown emails, login compares against a dummy hash with the **same** cost factor, so response time doesn't reveal which accounts exist.
- **Ownership checks:** Customer list queries always scope to `request.user.id` (passing someone else's `ownerId` returns `403`). Reading another user's instance returns `403 Forbidden`. Instance IDs are UUIDs.
- **Validation and errors:** Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) rejects unexpected fields. JSON bodies are capped at 32 KB (metadata at 4 KB). A global exception filter translates Postgres errors (including lock timeouts) into clean JSON responses without leaking SQL details.
- **Database TLS:** When TLS is on (`DB_SSL=true` or `sslmode=require` in the URL), server certificates are always verified (`rejectUnauthorized: true`). Public CAs such as Neon's work as-is. Private CAs go in `DB_SSL_CA`. SSL query parameters are removed from the URL because `pg` would otherwise let them silently override the TLS settings in code.
- **Configuration is validated at boot:** Bad values stop the app at startup instead of failing later: booleans are parsed strictly, `JWT_EXPIRES_IN` must be a valid duration, and `DATABASE_URL` must be a Postgres URL. In production, the placeholder secrets from `.env.example` are rejected, and Swagger is off unless `SWAGGER_ENABLED=true`.
- **Admin bootstrap:** Idempotent: a restart never overwrites the admin password. Safe when several replicas boot at once. It never promotes an existing `CUSTOMER` account that already uses `ADMIN_EMAIL`; it logs a warning instead.
- **Production defaults:** `helmet` headers, `@nestjs/throttler` rate limiting (stricter `10 req/min` on `/auth/login` and `/auth/register`), optional `TRUST_PROXY` and `CORS_ORIGINS`, `X-Request-Id` logging, non-root Docker user, and `exec node dist/main` as PID 1 so `SIGTERM` triggers graceful shutdown.

The Docker image runs `dist/database/migrate.js` before starting the API. The runner holds a Postgres advisory lock, so replicas that start together apply each migration exactly once. It connects through `DATABASE_URL_UNPOOLED` when that is set, because poolers in transaction mode don't support session locks. Error responses include a `requestId` that matches the `X-Request-Id` header.

## Endpoints

Base path: `/api/v1` (Swagger at `/docs`, health check at `/health`)

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Readiness: service + Postgres |
| `GET` | `/health/live` | Public | Liveness (no DB access) |
| `POST` | `/api/v1/auth/register` | Public | Create a `CUSTOMER` user and get a JWT |
| `POST` | `/api/v1/auth/login` | Public | Log in and get a JWT |
| `GET` | `/api/v1/auth/me` | Any | Current user info, role, active count, and limit |
| `POST` | `/api/v1/instances` | Customer, Admin | Register a product instance |
| `GET` | `/api/v1/instances` | Customer, Admin | List instances (customers see only theirs; admins can list all or filter by `ownerId`) |
| `GET` | `/api/v1/instances/:id` | Customer, Admin | Get one instance (owner or admin) |
| `POST` | `/api/v1/instances/:id/deactivate` | Owner, Admin | Deactivate an active instance (actor recorded in `deactivatedById`) |
| `PATCH` | `/api/v1/users/:id/limit` | Admin | Set or clear a user's instance limit override |

## Running the project

### Configuration

```bash
cp .env.example .env
# Fill in POSTGRES_PASSWORD and JWT_SECRET (openssl rand -base64 48).
# Optionally set ADMIN_EMAIL / ADMIN_PASSWORD (12+ chars) to provision an admin on boot.
```

`docker-compose.yml` ships **no default secrets**: `docker compose` refuses to start when `POSTGRES_*` or `JWT_SECRET` are missing. No admin account is created unless you set `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Postgres only listens on `127.0.0.1`.

### With Docker

```bash
docker compose up --build
```

Starts Postgres, applies migrations, provisions the admin (if configured), and serves the API on `http://localhost:3000`. Swagger is at `/docs` unless `NODE_ENV=production` without `SWAGGER_ENABLED=true`.

### Locally

```bash
docker compose up -d postgres
npm install
npm run migration:run
npm run start:dev
```

### Migrations

| Command | Purpose |
| --- | --- |
| `npm run migration:run` | Apply pending migrations (dev, TypeScript sources) |
| `npm run migration:run:prod` | Apply pending migrations from `dist/` (lock-protected) |
| `npm run migration:revert` | Revert the last migration |
| `npm run migration:check` | Show differences between the entities and the database (should be empty) |

### Deploying (Render + Neon)

`render.yaml` defines the service. Set `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (direct), `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in the dashboard. `JWT_SECRET` is generated by Render.

**Credential rotation:** Rotating `JWT_SECRET` invalidates every issued token. The admin bootstrap never overwrites an existing admin's password, so to rotate it, update the hash in the database (or delete the admin row and restart with the new `ADMIN_PASSWORD`).

## Running tests

```bash
npm test            # unit tests, no database needed
npm run test:e2e    # end-to-end against real Postgres
npm run test:all    # typecheck + unit + e2e
```

The e2e suite uses `TEST_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/product_instances_test`). It **never** falls back to `DATABASE_URL`, and it refuses to run against a database whose name doesn't contain `test`, because it truncates tables. The test database is created automatically if missing, and migrations run in Jest `globalSetup` **before** any Nest app boots, the same order as production. Tests also ignore your `.env`, apart from `TEST_DATABASE_URL`.

Coverage includes auth, RBAC and ownership failures, owner and admin deactivation, limits and the self-deactivation cooldown, concurrent duplicate/limit/deactivation races, DB check constraints, and admin bootstrap (first boot, idempotent restart, concurrent replicas, and no promotion of an existing customer).

CI (`.github/workflows/ci.yml`) runs typecheck, build, unit and e2e tests against Postgres, a schema-drift check, `npm audit`, and a Docker build.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) first. Report security problems privately, as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Juan Avendaño
