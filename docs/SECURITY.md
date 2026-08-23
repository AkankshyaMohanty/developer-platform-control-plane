# ForgeFlow security notes

Implemented in the portfolio edition:

- JWT authentication
- bcrypt password hashing for seeded demo users
- role-based permissions
- organization/team scoping
- idempotency keys
- per-route and global in-memory rate limiting
- durable audit events
- deployment policy gates
- quota checks
- CORS restricted by `WEB_ORIGIN`

## Free-tier tradeoff: in-memory rate limiting

Redis was removed from the zero-cost deployment. Rate-limit counters therefore
live in the API process and reset when Render restarts/spins down. This is fine
for a portfolio demo, but not sufficient for a horizontally scaled production
service. A production deployment should use a shared store or gateway-level
rate limiting.

## Demo queue processor

`POST /demo/process-queue` is authenticated and team scoped. It exists because
free background-worker compute is not available in the selected hosting plan.
Set:

```text
ENABLE_DEMO_PROCESSOR=false
```

if deploying the API with a real worker.

## Demo credentials

The seeded credentials are intentionally public demo credentials. Do not reuse
them for any real account or environment.
