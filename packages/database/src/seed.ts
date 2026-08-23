import bcrypt from "bcryptjs";
import { closePool, withTransaction } from "./index.js";

const passwordHash = await bcrypt.hash("ForgeFlow123!", 10);

try {
  await withTransaction(async (client) => {
    const org = await client.query<{ id: string }>(
      `INSERT INTO organizations(name)
       VALUES ('Acme Engineering')
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
    );
    const orgId = org.rows[0]!.id;

    const payments = await client.query<{ id: string }>(
      `INSERT INTO teams(organization_id, name)
       VALUES ($1, 'Payments')
       ON CONFLICT (organization_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [orgId],
    );
    const platform = await client.query<{ id: string }>(
      `INSERT INTO teams(organization_id, name)
       VALUES ($1, 'Platform')
       ON CONFLICT (organization_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [orgId],
    );

    const paymentsId = payments.rows[0]!.id;
    const platformId = platform.rows[0]!.id;

    await client.query(
      `INSERT INTO team_quotas(team_id, max_services, max_concurrent_deployments, max_production_deploys_per_hour)
       VALUES ($1,20,3,5), ($2,30,5,10)
       ON CONFLICT (team_id) DO UPDATE SET
         max_services = EXCLUDED.max_services,
         max_concurrent_deployments = EXCLUDED.max_concurrent_deployments,
         max_production_deploys_per_hour = EXCLUDED.max_production_deploys_per_hour,
         updated_at = now()`,
      [paymentsId, platformId],
    );

    const users = [
      ["admin@forgeflow.dev", "Platform Admin", "PlatformAdmin", platformId],
      ["lead@forgeflow.dev", "Payments Lead", "TeamLead", paymentsId],
      ["developer@forgeflow.dev", "Demo Developer", "Developer", paymentsId],
      ["viewer@forgeflow.dev", "Demo Viewer", "Viewer", paymentsId],
    ] as const;

    for (const [email, name, role, teamId] of users) {
      await client.query(
        `INSERT INTO users(organization_id, team_id, email, name, role, password_hash)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (email) DO UPDATE SET
           name = EXCLUDED.name,
           role = EXCLUDED.role,
           team_id = EXCLUDED.team_id,
           password_hash = EXCLUDED.password_hash`,
        [orgId, teamId, email, name, role, passwordHash],
      );
    }

    const admin = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE email = 'admin@forgeflow.dev'`,
    );

    await client.query(
      `INSERT INTO services(organization_id, owner_team_id, name, runtime, repository, created_by)
       VALUES
         ($1,$2,'orders-api','nodejs','github.com/example/orders-api',$4),
         ($1,$2,'billing-worker','nodejs','github.com/example/billing-worker',$4),
         ($1,$3,'platform-api','go','github.com/example/platform-api',$4)
       ON CONFLICT (organization_id, name) DO NOTHING`,
      [orgId, paymentsId, platformId, admin.rows[0]!.id],
    );
  });

  console.log("ForgeFlow seed complete.");
  console.log("Demo password: ForgeFlow123!");
} finally {
  await closePool();
}
