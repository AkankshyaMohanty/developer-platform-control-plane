# ForgeFlow free-tier deployment

This edition is designed so the public portfolio demo can run without a paid
background worker, Redis instance, or paid database.

## Topology

```text
Vercel Hobby (free, personal/non-commercial)
  └── apps/web        React/Vite portal
           |
           v
Render Free Web Service
  └── apps/api        Fastify API + bounded HTTP queue processor
           |
           v
Neon Free
  └── PostgreSQL      durable platform state + outbox
```

## Why there is no separate worker in the free deployment

Render Free supports Web Services, but free instances are not available for
Background Workers. The portfolio edition therefore exposes an authenticated
`POST /demo/process-queue` endpoint. Each request claims one pending PostgreSQL
outbox row with `FOR UPDATE SKIP LOCKED` and advances the deployment state by
one step.

The React portal calls this endpoint every few seconds while it is open. This
preserves durable queue state, concurrency-safe claims, idempotency and the
transactional outbox architecture without requiring always-on paid compute.

A production deployment should replace the HTTP processor with a dedicated
worker fleet or managed queue consumer.

## 1. Neon Free: PostgreSQL

Create one Neon project/database and copy its connection string.

Set it on Render as:

```text
DATABASE_URL=<Neon pooled or direct PostgreSQL URL>
```

The database schema remains standard PostgreSQL.

## 2. Render Free: API

Create a **Web Service** from the repository.

Keep the repository root as the service root because `apps/api` imports shared
workspace packages.

Use:

```text
Build Command:
npm install && npm run build:api

Start Command:
npm run start:free
```

`start:free` runs the idempotent migration and demo seed before starting the
Fastify API. This matters because Render Free does not provide shell access for
one-off commands.

Environment variables:

```text
DATABASE_URL=<Neon connection string>
JWT_SECRET=<long random value>
WEB_ORIGIN=https://<your-vercel-project>.vercel.app
ENABLE_DEMO_PROCESSOR=true
```

Do not set `PORT` manually. Render supplies it and ForgeFlow reads it.

Generate a public Render domain and verify:

```text
https://<render-service>.onrender.com/health
https://<render-service>.onrender.com/docs
```

Render Free web services spin down after inactivity, so the first request after
an idle period can take noticeably longer while the service wakes up.

## 3. Vercel Hobby: frontend only

Create/import a Vercel project and use:

```text
Root Directory: apps/web
Framework Preset: Vite
Build Command: npm run build
Output Directory: dist
```

Environment variable:

```text
VITE_API_URL=https://<render-service>.onrender.com
```

The frontend already contains `apps/web/vercel.json` to force Vite/static
framework detection.

## Cost target

The intended portfolio topology uses only free tiers:

- Vercel Hobby for the personal/non-commercial frontend
- Render Free Web Service for the API
- Neon Free for PostgreSQL

Free plans have usage and inactivity limits and can change. This topology is
for a portfolio/demo, not a production SLA.
