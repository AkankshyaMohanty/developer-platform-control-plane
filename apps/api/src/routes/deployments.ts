import type { FastifyInstance } from "fastify";
import type { CreateDeploymentInput } from "@forgeflow/contracts";
import { pool, withTransaction } from "@forgeflow/database";
import { evaluateDeploymentPolicy } from "@forgeflow/policy-engine";
import { authenticate, can, requirePermission } from "../auth.js";
import { writeAudit } from "../audit.js";
import { checkDeploymentQuota } from "../quota.js";

export async function deploymentRoutes(app: FastifyInstance) {
  app.get("/deployments", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("deployment:read")],
  }, async (request) => {
    const user = request.currentUser;
    const result = await pool.query(
      `SELECT d.id, d.environment, d.version, d.status, d.policy_decision, d.failure_reason,
              d.created_at, d.started_at, d.finished_at,
              s.id AS service_id, s.name AS service_name,
              t.id AS team_id, t.name AS team_name
       FROM deployments d
       JOIN services s ON s.id = d.service_id
       JOIN teams t ON t.id = s.owner_team_id
       WHERE d.organization_id = $1
         AND ($2::text = 'PlatformAdmin' OR s.owner_team_id = $3::uuid)
       ORDER BY d.created_at DESC LIMIT 100`,
      [user.organizationId, user.role, user.teamId],
    );
    return { items: result.rows };
  });

  app.get<{ Params: { id: string } }>("/deployments/:id", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("deployment:read")],
  }, async (request, reply) => {
    const user = request.currentUser;
    const result = await pool.query(
      `SELECT d.*, s.name AS service_name, s.owner_team_id, u.name AS requested_by_name
       FROM deployments d JOIN services s ON s.id = d.service_id JOIN users u ON u.id = d.requested_by
       WHERE d.id = $1 AND d.organization_id = $2`,
      [request.params.id, user.organizationId],
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ message: "Deployment not found." });
    if (user.role !== "PlatformAdmin" && row.owner_team_id !== user.teamId) return reply.code(403).send({ message: "Forbidden." });
    const events = await pool.query(`SELECT status, detail, created_at FROM deployment_events WHERE deployment_id = $1 ORDER BY created_at`, [request.params.id]);
    return { ...row, events: events.rows };
  });

  app.post<{ Body: CreateDeploymentInput; Headers: { "idempotency-key"?: string } }>("/deployments", {
    config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    preHandler: [async (request) => authenticate(app, request)],
  }, async (request, reply) => {
    const user = request.currentUser;
    const body = request.body;
    const key = request.headers["idempotency-key"]?.trim();
    if (!key || key.length < 8 || key.length > 200) return reply.code(400).send({ code: "IDEMPOTENCY_KEY_REQUIRED", message: "Idempotency-Key must be between 8 and 200 characters." });
    if (!body?.serviceId || !body.environment || !body.version || typeof body.testsPassed !== "boolean" || typeof body.imageScanned !== "boolean") {
      return reply.code(400).send({ code: "INVALID_DEPLOYMENT", message: "serviceId, environment, version, testsPassed and imageScanned are required." });
    }

    const permission = body.environment === "production" ? "deployment:create:production" : "deployment:create:nonprod";
    if (!can(user.role, permission)) return reply.code(403).send({ code: "FORBIDDEN", message: `Role ${user.role} cannot deploy to ${body.environment}.` });

    const result = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id, service_id, environment, version, status, policy_decision, created_at
         FROM deployments WHERE organization_id = $1 AND idempotency_key = $2`,
        [user.organizationId, key],
      );
      if (existing.rowCount) return { replayed: true, deployment: existing.rows[0] };

      const service = await client.query<{ id: string; owner_team_id: string; name: string }>(
        `SELECT id, owner_team_id, name FROM services WHERE id = $1 AND organization_id = $2`,
        [body.serviceId, user.organizationId],
      );
      const serviceRow = service.rows[0];
      if (!serviceRow) { const error = new Error("Service not found."); Object.assign(error, { statusCode: 404 }); throw error; }
      if (user.role !== "PlatformAdmin" && user.teamId !== serviceRow.owner_team_id) { const error = new Error("You can only deploy services owned by your team."); Object.assign(error, { statusCode: 403 }); throw error; }

      await checkDeploymentQuota(client, { teamId: serviceRow.owner_team_id, environment: body.environment });
      const policy = evaluateDeploymentPolicy(body);
      if (policy.decision === "block") {
        await writeAudit(client, { organizationId: user.organizationId, actorUserId: user.id, action: "deployment.blocked_by_policy", resourceType: "service", resourceId: serviceRow.id, metadata: { environment: body.environment, version: body.version, policy } });
        return { blocked: true, replayed: false, policy };
      }

      const status = policy.decision === "review" ? "awaiting_approval" : "queued";
      const inserted = await client.query(
        `INSERT INTO deployments(organization_id, service_id, environment, version, status, idempotency_key, policy_decision, metadata, requested_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)
         RETURNING id, service_id, environment, version, status, policy_decision, created_at`,
        [user.organizationId, serviceRow.id, body.environment, body.version.trim(), status, key, JSON.stringify(policy), JSON.stringify({ simulateFailureAt: body.simulateFailureAt ?? null }), user.id],
      );
      const deployment = inserted.rows[0];
      await client.query(`INSERT INTO deployment_events(deployment_id, status, detail) VALUES ($1,$2,$3)`, [deployment.id, status, status === "awaiting_approval" ? "Deployment is waiting for manual approval." : "Deployment request accepted and queued."]);
      if (status === "queued") {
        await client.query(`INSERT INTO outbox_events(organization_id, event_type, aggregate_id, payload) VALUES ($1,'deployment.requested',$2,$3::jsonb)`, [user.organizationId, deployment.id, JSON.stringify({ deploymentId: deployment.id })]);
      }
      await writeAudit(client, { organizationId: user.organizationId, actorUserId: user.id, action: "deployment.requested", resourceType: "deployment", resourceId: deployment.id, metadata: { serviceId: serviceRow.id, serviceName: serviceRow.name, environment: body.environment, version: body.version, status, policyDecision: policy.decision } });
      return { replayed: false, deployment, policy };
    });

    if ("blocked" in result && result.blocked) return reply.code(409).send({ code: "POLICY_BLOCKED", message: "Deployment was blocked by policy.", policy: result.policy });
    return reply.code(result.replayed ? 200 : 202).send(result);
  });

  app.post<{ Params: { id: string } }>("/deployments/:id/approve", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("deployment:approve")],
  }, async (request, reply) => {
    const user = request.currentUser;
    const approved = await withTransaction(async (client) => {
      const result = await client.query<{ id: string; status: string; owner_team_id: string }>(
        `SELECT d.id, d.status, s.owner_team_id
         FROM deployments d JOIN services s ON s.id = d.service_id
         WHERE d.id = $1 AND d.organization_id = $2 FOR UPDATE`,
        [request.params.id, user.organizationId],
      );
      const row = result.rows[0];
      if (!row) { const error = new Error("Deployment not found."); Object.assign(error, { statusCode: 404 }); throw error; }
      if (user.role !== "PlatformAdmin" && row.owner_team_id !== user.teamId) { const error = new Error("You can only approve deployments for your team."); Object.assign(error, { statusCode: 403 }); throw error; }
      if (row.status !== "awaiting_approval") { const error = new Error(`Deployment is ${row.status}, not awaiting approval.`); Object.assign(error, { statusCode: 409 }); throw error; }

      await client.query(`UPDATE deployments SET status = 'queued', approved_by = $2, approved_at = now() WHERE id = $1`, [row.id, user.id]);
      await client.query(`INSERT INTO deployment_events(deployment_id, status, detail) VALUES ($1,'queued','Manual approval granted; deployment queued.')`, [row.id]);
      await client.query(`INSERT INTO outbox_events(organization_id, event_type, aggregate_id, payload) VALUES ($1,'deployment.requested',$2,$3::jsonb)`, [user.organizationId, row.id, JSON.stringify({ deploymentId: row.id })]);
      await writeAudit(client, { organizationId: user.organizationId, actorUserId: user.id, action: "deployment.approved", resourceType: "deployment", resourceId: row.id });
      return { id: row.id, status: "queued" };
    });
    return reply.code(202).send(approved);
  });
}
