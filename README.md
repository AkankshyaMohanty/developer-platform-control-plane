# ForgeFlow — Developer Platform Control Plane

A backend-first self-service developer platform for service registration,
deployment policy, RBAC, quotas, idempotency, transactional outbox processing,
audit history, and durable deployment state.

## Free public-demo architecture

```text
Vercel Hobby
  apps/web (React/Vite)
       |
       v
Render Free Web Service
  apps/api (Fastify)
       |
       v
Neon Free PostgreSQL
  state + audit + outbox
```

This edition intentionally uses **no Redis and no separately deployed
background worker**, keeping the public portfolio demo on free services.

Render Free does not offer free Background Worker instances, so ForgeFlow uses
a bounded authenticated HTTP queue processor for the demo. The portal calls it
while open. Each request claims one PostgreSQL outbox row using:

```sql
FOR UPDATE SKIP LOCKED
```

and advances one state:

```text
queued
  -> validating
  -> provisioning
  -> deploying
  -> verifying
  -> succeeded / failed
```

A production edition would replace that HTTP processor with a dedicated worker
fleet while keeping the same transactional-outbox contract.

## Stack

- Node.js 22
- TypeScript
- Fastify
- PostgreSQL
- JWT + bcrypt
- React 19
- Vite
- Tailwind CSS
- Docker Compose (local PostgreSQL)
- npm workspaces
- Vitest

## Repository

```text
apps/
├── api/
└── web/

packages/
├── contracts/
├── database/
└── policy-engine/
```

## Backend capabilities

### RBAC

Roles:

```text
PlatformAdmin
TeamLead
Developer
Viewer
```

Developers can deploy non-production environments but cannot deploy
production. Team Leads and Platform Admins can approve reviewed deployments.

### Idempotency

Deployment requests require an `Idempotency-Key` header. The database enforces
one logical request per organization/key.

### Policy engine

Policy checks include:

- tests passed
- image scan passed
- production rollback version
- Terraform/InfraGuard-style risk score

Outcomes:

```text
PASS
REVIEW
BLOCK
```

### Quotas

Per-team limits:

- service count
- concurrent deployments
- production deployments/hour

### Transactional outbox

Deployment state and asynchronous work intent commit atomically in PostgreSQL.

### Audit events

Examples:

```text
service.created
deployment.requested
deployment.blocked_by_policy
deployment.approved
deployment.succeeded
deployment.failed
```

### Free-tier queue processor

`POST /demo/process-queue` is authenticated and team scoped. It advances at
most one queued outbox item per request and uses PostgreSQL row locking to
prevent duplicate claims.

### Rate limiting

The zero-cost edition uses Fastify's in-memory rate limiting. This is explicitly
a demo tradeoff; production multi-instance rate limiting should use a shared
store or edge/API-gateway policy.

## Local setup

```powershell
npm install
Copy-Item .env.example .env
docker compose up -d
npm run db:migrate
npm run db:seed
npm run dev
```

Open:

```text
Portal:  http://localhost:5173
API:     http://localhost:3000
Swagger: http://localhost:3000/docs
Health:  http://localhost:3000/health
```

## Demo users

Password for all seeded users:

```text
ForgeFlow123!
```

```text
admin@forgeflow.dev       PlatformAdmin
lead@forgeflow.dev        TeamLead
developer@forgeflow.dev   Developer
viewer@forgeflow.dev      Viewer
```

These are intentionally public local/demo credentials only.

## Build

```powershell
npm test
npm run build
```

For Render API only:

```text
Build Command: npm install && npm run build:api
Start Command: npm run start:free
```

For Vercel frontend:

```text
Root Directory: apps/web
Framework: Vite
Build: npm run build
Output: dist
```

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the exact free-tier steps.

## Free-tier limitations

- Render Free sleeps after inactivity, so first API access can cold-start.
- The HTTP processor only advances while the portal is active/requesting it.
- In-memory rate-limit state resets with the API process.
- Demo seeding runs on API startup to avoid requiring paid shell/one-off jobs.
- This is a portfolio/demo topology, not a production SLA.

## Production evolution

- dedicated workers / managed queue
- shared rate-limit store or API gateway
- OIDC/SSO instead of seeded local users
- OpenTelemetry
- rollback/cancellation workflows
- policy-as-code
- external deployment provider adapters
- worker leases/heartbeats and dead-letter handling
- GitHub webhook verification

## Suggested commit

```text
feat: adapt ForgeFlow for zero-cost portfolio deployment
```
