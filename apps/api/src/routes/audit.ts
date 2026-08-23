import type { FastifyInstance } from "fastify";
import { pool } from "@forgeflow/database";
import { authenticate, requirePermission } from "../auth.js";

export async function auditRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { action?: string; limit?: string } }>("/audit-events", {
    preHandler: [async (request) => authenticate(app, request), requirePermission("audit:read")],
  }, async (request) => {
    const user = request.currentUser;
    const limit = Math.min(Math.max(Number(request.query.limit ?? 50) || 50, 1), 200);
    const result = await pool.query(
      `SELECT a.id, a.action, a.resource_type, a.resource_id, a.metadata, a.created_at,
              u.email AS actor_email, u.name AS actor_name
       FROM audit_events a LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.organization_id = $1 AND ($2::text IS NULL OR a.action = $2)
       ORDER BY a.created_at DESC LIMIT $3`,
      [user.organizationId, request.query.action ?? null, limit],
    );
    return { items: result.rows };
  });
}
