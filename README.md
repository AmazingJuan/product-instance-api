# Product Instance Management API

Standalone NestJS + PostgreSQL API for registering and deactivating product instances, with role-based access control, configurable limits, and safe handling for concurrent requests.

## Architecture

The app is split into a few small NestJS modules:

- `auth`: signup, login, JWT Bearer guard, `RolesGuard`, optional admin bootstrap on startup, and `/auth/me` to check current usage and limit.
- `users`: user model (`CUSTOMER` and `ADMIN` roles), per-user `instance_limit` overrides, and admin endpoint to update limits.
- `instances`: registering, listing (paginated), fetching, and admin-only deactivation of product instances (owned via `owner_id -> users.id`).
- `database`: TypeORM migrations (`synchronize: false`) with Postgres constraints, connection pooling, and lock/statement timeouts.
- `health`: `/health` endpoint that runs a quick DB check.

### Roles and permissions

- `CUSTOMER` (default on public signup): can register instances up to their limit, list their own instances, and view their own instance details. Cannot deactivate instances (not even their own) and cannot change limits.
- `ADMIN` (provisioned via `ADMIN_EMAIL` and `ADMIN_PASSWORD` env vars, never via public signup): can list and inspect instances across all users, deactivate any active instance, and configure per-user instance limits.

### How concurrency, duplicates, and limits work

- **Per-owner row locks:** Registering an instance runs inside a transaction that locks the owner row in `users` with `SELECT ... FOR UPDATE`. Concurrent requests for the same user wait their turn so they can't slip past the limit, while different users don't block each other.
- **Partial unique index:** `uq_product_instances_active_key` covers `(owner_id, product_id, instance_key) WHERE status = 'ACTIVE'`. Duplicate active registrations return `409 Conflict`. Once an admin deactivates an instance, the slot and key open back up while keeping the old record for history.
- **Safe deactivation:** Deactivating locks the instance row (`FOR UPDATE`) and returns `409 Conflict` if it's already deactivated.
- **Configurable limits:** Set `DEFAULT_INSTANCE_LIMIT` in the environment, or override it per user via `PATCH /api/v1/users/:id/limit` (admin only).
- **Database constraints:** Postgres `CHECK` constraints make sure limits are positive, keys aren't empty, and `status` always matches `deactivated_at` (`ACTIVE` has `deactivated_at IS NULL`, `DEACTIVATED` has a timestamp).

## Security decisions

- **Auth, roles, and passwords:** JWT Bearer auth locked to `HS256` with issuer checks. `JwtAuthGuard` reads the current user and role from Postgres on each request, so role revocations or deleted accounts take effect right away instead of waiting for token expiry. Public signup always assigns `CUSTOMER` and rejects extra fields like `role`. Passwords use `bcryptjs` (cost 12), `password_hash` has `select: false`, and login runs a dummy compare on unknown emails so it doesn't leak registered accounts.
- **Ownership checks:** Customer list queries always scope to `request.user.id` (passing someone else's `ownerId` returns `403`). Reading another user's instance returns `403 Forbidden`. Instance IDs are UUIDs.
- **Validation and errors:** Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) rejects unexpected fields. JSON bodies are capped at 32 KB (metadata at 4 KB). A global exception filter translates Postgres errors (including lock timeouts) into clean JSON responses without leaking SQL details.
- **Production defaults:** `helmet` headers, `@nestjs/throttler` rate limiting (stricter `10 req/min` on `/auth/login` and `/auth/register`), optional `TRUST_PROXY` and `CORS_ORIGINS`, `X-Request-Id` logging, non-root Docker user, and `exec node dist/main` as PID 1 so `SIGTERM` triggers graceful shutdown.

Note: the Docker image runs pending migrations on startup so single-container deploys work out of the box. If you run multiple replicas, run `npm run migration:run:prod` as a separate pre-deploy step instead.

## Endpoints

Base path: `/api/v1` (Swagger at `/docs`, health check at `/health`)

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Service + Postgres health check |
| `POST` | `/api/v1/auth/register` | Public | Create a `CUSTOMER` user and get a JWT |
| `POST` | `/api/v1/auth/login` | Public | Log in and get a JWT |
| `GET` | `/api/v1/auth/me` | Any | Current user info, role, active count, and limit |
| `POST` | `/api/v1/instances` | Customer, Admin | Register a product instance |
| `GET` | `/api/v1/instances` | Customer, Admin | List instances (customers see only theirs; admins can list all or filter by `ownerId`) |
| `GET` | `/api/v1/instances/:id` | Customer, Admin | Get one instance (owner or admin) |
| `POST` | `/api/v1/instances/:id/deactivate` | Admin | Deactivate an active instance |
| `PATCH` | `/api/v1/users/:id/limit` | Admin | Set or clear a user's instance limit override |

## Running the project

### With Docker

```bash
docker compose up --build
```

Starts Postgres, runs migrations, provisions the default admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`, and serves the API on `http://localhost:3000` (Swagger UI at `http://localhost:3000/docs`).

### Locally

```bash
cp .env.example .env
docker compose up -d postgres
npm install
npm run migration:run
npm run start:dev
```

## Running tests

Unit tests (no database required):

```bash
npm test
```

End-to-end tests against real Postgres (covers auth, RBAC, ownership failures, limits, concurrent duplicate/limit/deactivation races, and DB check constraints):

```bash
docker compose up -d postgres
npm run test:e2e
```
