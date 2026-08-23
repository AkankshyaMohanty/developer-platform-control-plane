# ForgeFlow architecture

## Core write path

Deployment creation uses a PostgreSQL transaction to persist the logical
request, status history, audit event and outbox event together.

```text
BEGIN
  deployment
  deployment_event
  outbox_event
  audit_event
COMMIT
```

That prevents the classic dual-write failure where application state commits
but asynchronous work publication is lost.

## Free-tier execution model

The public demo deliberately has no always-on worker. Instead, an authenticated
HTTP processor advances one durable outbox item per call.

```text
POST /demo/process-queue
       |
       v
SELECT outbox row
FOR UPDATE SKIP LOCKED
       |
       v
advance exactly one state
       |
       +-- pending again in 2s (more work)
       |
       +-- done (terminal)
```

The state machine is:

```text
queued -> validating -> provisioning -> deploying -> verifying -> succeeded
```

Failure injection can transition a selected stage to `failed`.

`SKIP LOCKED` means concurrent processor requests do not wait on or claim the
same outbox row. The logical request remains idempotent through the unique
`(organization_id, idempotency_key)` constraint.

## Production evolution

For a real platform, keep the same database/outbox contract but replace the
HTTP demo processor with a continuously running worker service or managed queue
consumer. Add leases/heartbeats, stronger retry/dead-letter policy, telemetry,
and external deployment-provider idempotency.
