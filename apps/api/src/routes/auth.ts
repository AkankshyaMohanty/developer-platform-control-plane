import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { pool } from "@forgeflow/database";

export async function authRoutes(app: FastifyInstance) {
  app.post<{ Body: { email?: string; password?: string } }>("/auth/login", async (request, reply) => {
    const email = request.body?.email?.trim().toLowerCase();
    const password = request.body?.password ?? "";
    if (!email || !password) return reply.code(400).send({ code: "INVALID_CREDENTIALS", message: "Email and password are required." });

    const result = await pool.query<{
      id: string; organization_id: string; team_id: string | null; email: string; name: string;
      role: "PlatformAdmin" | "TeamLead" | "Developer" | "Viewer"; password_hash: string;
    }>(`SELECT id, organization_id, team_id, email, name, role, password_hash FROM users WHERE email = $1`, [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return reply.code(401).send({ code: "INVALID_CREDENTIALS", message: "Invalid email or password." });
    }

    const token = await reply.jwtSign(
      {
        sub: user.id,
        organizationId: user.organization_id,
        teamId: user.team_id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
      {
        sign: {
          expiresIn: "8h",
        },
      },
    );

    return { token, user: { id: user.id, organizationId: user.organization_id, teamId: user.team_id, email: user.email, name: user.name, role: user.role } };
  });
}
