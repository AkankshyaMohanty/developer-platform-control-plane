import type pg from "pg";
import { pool, withTransaction } from "@forgeflow/database";

const workerId = process.env.WORKER_ID ?? `worker-${process.pid}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const maxAttempts = 4;

type OutboxRow = { id: number; aggregate_id: string; payload: { deploymentId?: string }; attempts: number };

async function recoverExpiredLeases() {
  await pool.query(
    `UPDATE outbox_events
     SET status = 'pending', locked_by = NULL, locked_at = NULL, available_at = now(),
         last_error = COALESCE(last_error, 'Recovered expired worker lease')
     WHERE status = 'processing' AND locked_at < now() - interval '5 minutes'`,
  );
}

async function claimEvent(): Promise<OutboxRow | null> {
  return withTransaction(async (client) => {
    const result = await client.query<OutboxRow>(
      `SELECT id, aggregate_id, payload, attempts
       FROM outbox_events
       WHERE status = 'pending' AND available_at <= now()
       ORDER BY id
       FOR UPDATE SKIP LOCKED
       LIMIT 1`,
    );
    const row = result.rows[0];
    if (!row) return null;
    await client.query(
      `UPDATE outbox_events SET status = 'processing', locked_by = $2, locked_at = now(), attempts = attempts + 1 WHERE id = $1`,
      [row.id, workerId],
    );
    return row;
  });
}

async function setStatus(client: pg.PoolClient, deploymentId: string, status: string, detail: string) {
  const terminal = status === "succeeded" || status === "failed";
  await client.query(
    `UPDATE deployments
     SET status = $2,
         started_at = CASE WHEN started_at IS NULL AND $2 <> 'queued' THEN now() ELSE started_at END,
         finished_at = CASE WHEN $3 THEN now() ELSE finished_at END
     WHERE id = $1`,
    [deploymentId, status, terminal],
  );
  await client.query(`INSERT INTO deployment_events(deployment_id, status, detail) VALUES ($1,$2,$3)`, [deploymentId, status, detail]);
}

async function processDeployment(deploymentId: string) {
  const current = await pool.query<{ id: string; status: string; organization_id: string; metadata: { simulateFailureAt?: string | null } }>(
    `SELECT id, status, organization_id, metadata FROM deployments WHERE id = $1`,
    [deploymentId],
  );
  const deployment = current.rows[0];
  if (!deployment) throw new Error(`Deployment ${deploymentId} not found.`);
  if (["succeeded","failed","cancelled"].includes(deployment.status)) return;

  const steps = [
    ["validating", "Validating deployment request and runtime contract."],
    ["provisioning", "Provisioning environment dependencies."],
    ["deploying", "Deploying requested service version."],
    ["verifying", "Running post-deployment verification checks."],
  ] as const;

  for (const [status, detail] of steps) {
    await withTransaction((client) => setStatus(client, deployment.id, status, detail));
    await sleep(700);
    if (deployment.metadata?.simulateFailureAt === status) {
      await withTransaction(async (client) => {
        await client.query(`UPDATE deployments SET failure_reason = $2 WHERE id = $1`, [deployment.id, `Simulated failure during ${status}.`]);
        await setStatus(client, deployment.id, "failed", `Deployment failed during ${status}.`);
        await client.query(
          `INSERT INTO audit_events(organization_id, actor_user_id, action, resource_type, resource_id, metadata)
           VALUES ($1,NULL,'deployment.failed','deployment',$2,$3::jsonb)`,
          [deployment.organization_id, deployment.id, JSON.stringify({ failedAt: status, workerId })],
        );
      });
      return;
    }
  }

  await withTransaction(async (client) => {
    await setStatus(client, deployment.id, "succeeded", "Deployment completed successfully.");
    await client.query(
      `INSERT INTO audit_events(organization_id, actor_user_id, action, resource_type, resource_id, metadata)
       VALUES ($1,NULL,'deployment.succeeded','deployment',$2,$3::jsonb)`,
      [deployment.organization_id, deployment.id, JSON.stringify({ workerId })],
    );
  });
}

async function completeEvent(eventId: number) {
  await pool.query(`UPDATE outbox_events SET status = 'done', processed_at = now(), locked_by = NULL, locked_at = NULL WHERE id = $1`, [eventId]);
}

async function failEvent(event: OutboxRow, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const attempt = event.attempts + 1;
  if (attempt >= maxAttempts) {
    await pool.query(`UPDATE outbox_events SET status = 'failed', last_error = $2, locked_by = NULL, locked_at = NULL WHERE id = $1`, [event.id, message]);
    return;
  }
  const delaySeconds = 2 ** attempt;
  await pool.query(
    `UPDATE outbox_events
     SET status = 'pending', available_at = now() + ($2::int * interval '1 second'), last_error = $3, locked_by = NULL, locked_at = NULL
     WHERE id = $1`,
    [event.id, delaySeconds, message],
  );
}

console.log(`ForgeFlow worker starting as ${workerId}`);
await recoverExpiredLeases();
let stopping = false;
let lastLeaseRecovery = Date.now();
process.on("SIGINT", () => { stopping = true; });
process.on("SIGTERM", () => { stopping = true; });

while (!stopping) {
  if (Date.now() - lastLeaseRecovery >= 60_000) {
    await recoverExpiredLeases();
    lastLeaseRecovery = Date.now();
  }

  const event = await claimEvent();
  if (!event) { await sleep(1000); continue; }
  try {
    await processDeployment(event.payload?.deploymentId ?? event.aggregate_id);
    await completeEvent(event.id);
  } catch (error) {
    console.error("Worker event failed", event.id, error);
    await failEvent(event, error);
  }
}

await pool.end();
console.log("ForgeFlow worker stopped.");
