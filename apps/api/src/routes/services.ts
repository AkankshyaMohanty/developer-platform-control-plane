import type { FastifyInstance } from "fastify";
import type { CreateServiceInput } from "@forgeflow/contracts";
import { pool, withTransaction } from "@forgeflow/database";
import { authenticate, requirePermission } from "../auth.js";
import { writeAudit } from "../audit.js";
import { checkServiceQuota } from "../quota.js";

export async function serviceRoutes(app: FastifyInstance) {
  app.get("/services", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("service:read")],
  }, async (request) => {
    const user = request.currentUser;
    const result = await pool.query(
      `SELECT s.id, s.name, s.runtime, s.repository, s.created_at,
              t.id AS team_id, t.name AS team_name
       FROM services s JOIN teams t ON t.id = s.owner_team_id
       WHERE s.organization_id = $1
         AND ($2::text = 'PlatformAdmin' OR s.owner_team_id = $3::uuid)
       ORDER BY s.name`,
      [user.organizationId, user.role, user.teamId],
    );
    return { items: result.rows };
  });

  app.post<{ Body: CreateServiceInput }>("/services", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("service:create")],
  }, async (request, reply) => {
    const user = request.currentUser;
    const body = request.body;
    if (!body?.name || !body.ownerTeamId || !body.runtime || !body.repository) {
      return reply.code(400).send({ code: "INVALID_SERVICE", message: "name, ownerTeamId, runtime and repository are required." });
    }
    if (user.role !== "PlatformAdmin" && user.teamId !== body.ownerTeamId) {
      return reply.code(403).send({ code: "TEAM_SCOPE_VIOLATION", message: "You can only create services for your own team." });
    }

    const created = await withTransaction(async (client) => {
      await checkServiceQuota(client, body.ownerTeamId);
      const team = await client.query(`SELECT id FROM teams WHERE id = $1 AND organization_id = $2`, [body.ownerTeamId, user.organizationId]);
      if (!team.rowCount) { const error = new Error("Team not found."); Object.assign(error, { statusCode: 404 }); throw error; }

      const service = await client.query(
        `INSERT INTO services(organization_id, owner_team_id, name, runtime, repository, created_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, name, runtime, repository, owner_team_id, created_at`,
        [user.organizationId, body.ownerTeamId, body.name.trim(), body.runtime, body.repository.trim(), user.id],
      );
      const row = service.rows[0];
      await writeAudit(client, { organizationId: user.organizationId, actorUserId: user.id, action: "service.created", resourceType: "service", resourceId: row.id, metadata: { name: row.name, teamId: body.ownerTeamId } });
      return row;
    });
    return reply.code(201).send(created);
  });
}
