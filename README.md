# ForgeFlow — Developer Platform Control Plane

A production-style self-service developer platform for registering services,
requesting deployments, enforcing policy and quotas, approving changes,
processing asynchronous workflows, and recording durable audit history.

Unlike a frontend-only simulator, ForgeFlow contains a real API, PostgreSQL
schema, Redis-backed rate limiting, asynchronous worker, transactional outbox,
RBAC, quotas, idempotency and durable deployment state.

## Architecture

```text
Developer / Team Lead
        |
        v
   React portal
        |
        v
  Fastify REST API
        |
        +-- JWT authentication
        +-- RBAC + team scoping
        +-- Redis rate limits
        +-- quotas
        +-- deployment policy
        +-- idempotency
        |
        v
    PostgreSQL
        |
        +-- services
        +-- deployments
        +-- deployment_events
        +-- audit_events
        +-- outbox_events
        |
        v
Transactional outbox
        |
        v
 Worker fleet
 FOR UPDATE SKIP LOCKED
        |
        v
validating -> provisioning -> deploying -> verifying -> succeeded/failed
```

## Stack

- Node.js 22 + TypeScript
- Fastify
- PostgreSQL
- Redis
- JWT + bcrypt
- Swagger / OpenAPI
- React + Vite + Tailwind CSS
- Docker Compose
- Vitest
- npm workspaces

## Repository layout

```text
apps/
├── api/
├── worker/
└── web/

packages/
├── contracts/
├── database/
└── policy-engine/
```

## v0.1 capabilities

### RBAC

| Capability | Admin | Team Lead | Developer | Viewer |
|---|---:|---:|---:|---:|
| Read services | ✓ | ✓ | ✓ | ✓ |
| Create service | ✓ | ✓ |  |  |
| Deploy non-production | ✓ | ✓ | ✓ |  |
| Deploy production | ✓ | ✓ |  |  |
| Approve deployment | ✓ | ✓ |  |  |
| Read audit events | ✓ | ✓ |  |  |

Non-admin users are scoped to their own team.

### Idempotency

Every deployment request requires:

```http
Idempotency-Key: deploy-orders-staging-2.8.1
```

Repeated calls with the same organization/key return the existing deployment.

### Policy engine

Inputs include:

- tests passed
- image scan passed
- rollback version
- Terraform risk score

Examples:

```text
staging + tests + scan + Terraform 18    -> PASS
production without rollback             -> REVIEW
Terraform risk 91                        -> BLOCK
```

### Approval workflow

```text
request
  |
policy = review
  |
awaiting_approval
  |
TeamLead / PlatformAdmin
  |
POST /deployments/:id/approve
  |
queued
```

### Quotas

Per-team limits:

- maximum services
- concurrent active deployments
- production deployments per hour

Quota violations return HTTP 429.

### Transactional outbox

Deployment persistence and work publication happen in one database transaction:

```text
BEGIN
  INSERT deployment
  INSERT deployment_event
  INSERT outbox_event
  INSERT audit_event
COMMIT
```

This avoids committing application state while losing the message that should
trigger asynchronous work.

### Worker concurrency

Workers claim jobs using:

```sql
SELECT id, aggregate_id, payload, attempts
FROM outbox_events
WHERE status = 'pending'
  AND available_at <= now()
ORDER BY id
FOR UPDATE SKIP LOCKED
LIMIT 1;
```

The worker includes:

- `locked_by` / `locked_at` worker leases
- expired lease recovery
- exponential retries
- terminal failed outbox state
- durable deployment status events
- optional failure injection for demos

### Audit trail

Events include:

```text
service.created
deployment.requested
deployment.blocked_by_policy
deployment.approved
deployment.succeeded
deployment.failed
```

### Rate limiting

Redis-backed defaults:

```text
Global API:          100 requests/minute
Deployment request:  20 requests/minute
```

## Local setup

### 1. Install

```bash
npm install
```

### 2. Environment

PowerShell:

```powershell
Copy-Item .env.example .env
```

### 3. Start PostgreSQL + Redis

```bash
docker compose up -d
```

### 4. Migrate

```bash
npm run db:migrate
```

### 5. Seed demo data

```bash
npm run db:seed
```

### 6. Start API + worker + portal

```bash
npm run dev
```

Open:

```text
Portal       http://localhost:5173
API          http://localhost:3000
Swagger      http://localhost:3000/docs
Health       http://localhost:3000/health
```

## Demo users

Password for all seeded demo users:

```text
ForgeFlow123!
```

```text
admin@forgeflow.dev       PlatformAdmin
lead@forgeflow.dev        TeamLead
developer@forgeflow.dev   Developer
viewer@forgeflow.dev      Viewer
```

These credentials are deliberately local demo data only.

## Demo scenarios

### RBAC

Login as `developer@forgeflow.dev` and attempt production deployment.

Expected: HTTP 403.

### Idempotency

Send the same deployment request with the same `Idempotency-Key` twice.

Expected second response:

```json
{ "replayed": true }
```

### Policy block

Set Terraform risk to 91.

Expected: HTTP 409 `POLICY_BLOCKED`.

### Approval

Login as TeamLead and request production with no rollback version.

Expected status: `awaiting_approval`.

Approve from the portal or:

```http
POST /deployments/<id>/approve
```

### Worker failure

API supports:

```json
{ "simulateFailureAt": "deploying" }
```

The durable history becomes:

```text
queued
validating
provisioning
deploying
failed
```

## Tests

```bash
npm test
```

Initial tests cover deployment policy behavior.

## Production gaps intentionally documented

A real internal developer platform would also need:

- OIDC/SSO rather than local passwords
- secret-manager integration and key rotation
- request/response schema validation
- migration version tracking
- OpenTelemetry traces, metrics and structured logs
- environment-specific approval policy
- webhook signature validation
- real deployment providers
- cancellation and rollback workflows
- worker heartbeat/lease renewal
- GitHub/GitLab integration
- SBOM/provenance policy
- policy-as-code integration
- tenant isolation controls
- pagination/retention
- disaster recovery
- CI security scanning

## Suggested v0.2

- GitHub webhook -> deployment workflow
- InfraGuard result ingestion
- deployment approval history UI
- audit-log UI
- team quota administration
- OpenTelemetry instrumentation
- outbox backlog dashboard
- cancellation + rollback
- worker heartbeat renewal
- API integration tests

## Suggested first commit

```text
feat: add developer platform control plane with RBAC and async deployments
```


## Deployment note

Do not deploy the entire monorepo as one Vercel application. Vercel is appropriate
for `apps/web`; the Fastify API and continuously polling outbox worker need a host
that supports persistent Node processes. See `docs/DEPLOYMENT.md`.
