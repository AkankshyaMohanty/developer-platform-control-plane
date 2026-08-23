import type { AuthUser } from "@forgeflow/contracts";
import { withTransaction } from "@forgeflow/database";

const transitions: Record<string, string> = {
  queued: "validating",
  validating: "provisioning",
  provisioning: "deploying",
  deploying: "verifying",
  verifying: "succeeded",
};

type ClaimedEvent = {
  event_id: number;
  deployment_id: string;
  deployment_status: string;
  organization_id: string;
  owner_team_id: string;
  metadata: { simulateFailureAt?: string | null } | null;
};

/**
 * Free-tier demo processor.
 *
 * A paid/production deployment would run the same state machine in a dedicated
 * worker service. Render Free does not provide free background workers, so the
 * portfolio deployment advances one queued event per authenticated HTTP call.
 * The claim still uses PostgreSQL FOR UPDATE SKIP LOCKED, preserving the
 * concurrency/idempotency lesson without requiring always-on compute.
 */
export async function processOneQueuedEvent(user: AuthUser) {
  return withTransaction(async (client) => {
    const claimed = await client.query<ClaimedEvent>(
      `SELECT
         o.id AS event_id,
         o.aggregate_id AS deployment_id,
         d.status AS deployment_status,
         d.organization_id,
         s.owner_team_id,
         d.metadata
       FROM outbox_events o
       JOIN deployments d ON d.id = o.aggregate_id
       JOIN services s ON s.id = d.service_id
       WHERE o.status = 'pending'
         AND o.available_at <= now()
         AND o.organization_id = $1
         AND ($2::text = 'PlatformAdmin' OR s.owner_team_id = $3::uuid)
       ORDER BY o.id
       FOR UPDATE OF o SKIP LOCKED
       LIMIT 1`,
      [user.organizationId, user.role, user.teamId],
    );

    const event = claimed.rows[0];
    if (!event) {
      return { processed: false as const, reason: "no-work" };
    }

    await client.query(
      `UPDATE outbox_events
       SET status = 'processing', locked_by = $2, locked_at = now()
       WHERE id = $1`,
      [event.event_id, `http:${user.id}`],
    );

    const nextStatus = transitions[event.deployment_status];
    if (!nextStatus) {
      await client.query(
        `UPDATE outbox_events
         SET status = 'done', processed_at = now(), locked_by = NULL, locked_at = NULL
         WHERE id = $1`,
        [event.event_id],
      );
      return {
        processed: true as const,
        deploymentId: event.deployment_id,
        status: event.deployment_status,
        terminal: true,
      };
    }

    const detailByStatus: Record<string, string> = {
      validating: "Validating deployment request and runtime contract.",
      provisioning: "Provisioning environment dependencies.",
      deploying: "Deploying requested service version.",
      verifying: "Running post-deployment verification checks.",
      succeeded: "Deployment completed successfully.",
    };

    await client.query(
      `UPDATE deployments
       SET status = $2,
           started_at = CASE
             WHEN started_at IS NULL AND $2 <> 'queued' THEN now()
             ELSE started_at
           END,
           finished_at = CASE WHEN $2 = 'succeeded' THEN now() ELSE finished_at END
       WHERE id = $1`,
      [event.deployment_id, nextStatus],
    );

    await client.query(
      `INSERT INTO deployment_events(deployment_id, status, detail)
       VALUES ($1,$2,$3)`,
      [
        event.deployment_id,
        nextStatus,
        detailByStatus[nextStatus] ?? `Deployment advanced to ${nextStatus}.`,
      ],
    );

    const simulateFailureAt = event.metadata?.simulateFailureAt ?? null;
    if (simulateFailureAt === nextStatus) {
      const reason = `Simulated failure during ${nextStatus}.`;
      await client.query(
        `UPDATE deployments
         SET status = 'failed', failure_reason = $2, finished_at = now()
         WHERE id = $1`,
        [event.deployment_id, reason],
      );
      await client.query(
        `INSERT INTO deployment_events(deployment_id, status, detail)
         VALUES ($1,'failed',$2)`,
        [event.deployment_id, reason],
      );
      await client.query(
        `UPDATE outbox_events
         SET status = 'done', processed_at = now(), locked_by = NULL, locked_at = NULL
         WHERE id = $1`,
        [event.event_id],
      );
      await client.query(
        `INSERT INTO audit_events(
           organization_id, actor_user_id, action, resource_type, resource_id, metadata
         ) VALUES ($1,NULL,'deployment.failed','deployment',$2,$3::jsonb)`,
        [
          event.organization_id,
          event.deployment_id,
          JSON.stringify({ failedAt: nextStatus, processor: "free-tier-http" }),
        ],
      );
      return {
        processed: true as const,
        deploymentId: event.deployment_id,
        status: "failed",
        terminal: true,
      };
    }

    if (nextStatus === "succeeded") {
      await client.query(
        `UPDATE outbox_events
         SET status = 'done', processed_at = now(), locked_by = NULL, locked_at = NULL
         WHERE id = $1`,
        [event.event_id],
      );
      await client.query(
        `INSERT INTO audit_events(
           organization_id, actor_user_id, action, resource_type, resource_id, metadata
         ) VALUES ($1,NULL,'deployment.succeeded','deployment',$2,$3::jsonb)`,
        [
          event.organization_id,
          event.deployment_id,
          JSON.stringify({ processor: "free-tier-http" }),
        ],
      );
      return {
        processed: true as const,
        deploymentId: event.deployment_id,
        status: "succeeded",
        terminal: true,
      };
    }

    await client.query(
      `UPDATE outbox_events
       SET status = 'pending',
           available_at = now() + interval '2 seconds',
           locked_by = NULL,
           locked_at = NULL
       WHERE id = $1`,
      [event.event_id],
    );

    return {
      processed: true as const,
      deploymentId: event.deployment_id,
      status: nextStatus,
      terminal: false,
    };
  });
}
