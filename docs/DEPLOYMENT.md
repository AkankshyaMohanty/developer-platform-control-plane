# ForgeFlow deployment

ForgeFlow has three different runtime shapes and should not be deployed as one Vercel application.

## Recommended topology

```text
Vercel
  └── apps/web        React/Vite portal

Backend host (Railway / Render / Fly.io / AWS)
  ├── apps/api        long-running Fastify API
  └── apps/worker     continuous PostgreSQL outbox worker

Managed services
  ├── PostgreSQL
  └── Redis
```

## Vercel: deploy only the web app

Create a Vercel project from the repository and set:

```text
Root Directory: apps/web
Framework Preset: Vite
Build Command: npm run build
Output Directory: dist
```

Set:

```text
VITE_API_URL=https://<your-api-host>
```

`apps/web/package.json` now declares TypeScript locally, so Vercel does not depend on a compiler binary hoisted from the monorepo root.

## Backend API

Deploy the repository to a host that supports a persistent Node process.

Build from the repository root:

```bash
npm install
npm run build
```

Run API:

```bash
npm run start -w @forgeflow/api
```

Required variables:

```text
DATABASE_URL=...
REDIS_URL=...
JWT_SECRET=...
API_PORT=3000
WEB_ORIGIN=https://<your-vercel-site>
```

## Worker

Run a second service from the same repository/build:

```bash
npm run start -w @forgeflow/worker
```

Required variables:

```text
DATABASE_URL=...
WORKER_ID=worker-prod-1
```

The worker is intentionally a continuous process that polls and claims PostgreSQL outbox rows with `FOR UPDATE SKIP LOCKED`. It should not be implemented as a Vercel request function.

## Database initialization

Against the production `DATABASE_URL`:

```bash
npm run db:migrate
npm run db:seed
```

For a public demo, replace the seeded password/users before exposing the API broadly.


## Vercel frontend framework override

The frontend app contains `apps/web/vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist"
}
```

When the Vercel Project Root Directory is `apps/web`, this prevents a stale
Fastify/Node framework preset from trying to locate `app.ts` or `server.ts`
after the Vite static build succeeds.

Recommended Vercel project settings:

- Root Directory: `apps/web`
- Framework Preset: `Vite`
- Build Command: `npm run build`
- Output Directory: `dist`
- Install Command: automatic / `npm install`
- Environment: `VITE_API_URL=https://<backend-host>`
