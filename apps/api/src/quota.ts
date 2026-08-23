import type pg from "pg";

export async function checkServiceQuota(client: pg.PoolClient, teamId: string) {
  const result = await client.query<{ max_services: number; current_services: number }>(
    `SELECT q.max_services, COUNT(s.id)::int AS current_services
     FROM team_quotas q
     LEFT JOIN services s ON s.owner_team_id = q.team_id
     WHERE q.team_id = $1
     GROUP BY q.max_services`,
    [teamId],
  );
  const row = result.rows[0];
  if (row && row.current_services >= row.max_services) {
    const error = new Error(`Service quota exceeded (${row.current_services}/${row.max_services}).`);
    Object.assign(error, { statusCode: 429, code: "SERVICE_QUOTA_EXCEEDED" });
    throw error;
  }
}

export async function checkDeploymentQuota(client: pg.PoolClient, input: { teamId: string; environment: string }) {
  const quota = await client.query<{ max_concurrent_deployments: number; max_production_deploys_per_hour: number }>(
    `SELECT max_concurrent_deployments, max_production_deploys_per_hour FROM team_quotas WHERE team_id = $1`,
    [input.teamId],
  );
  const row = quota.rows[0];
  if (!row) return;

  const active = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM deployments d
     JOIN services s ON s.id = d.service_id
     WHERE s.owner_team_id = $1
       AND d.status IN ('queued','validating','provisioning','deploying','verifying')`,
    [input.teamId],
  );
  if (active.rows[0]!.count >= row.max_concurrent_deployments) {
    const error = new Error(`Concurrent deployment quota exceeded (${active.rows[0]!.count}/${row.max_concurrent_deployments}).`);
    Object.assign(error, { statusCode: 429, code: "CONCURRENT_DEPLOYMENT_QUOTA_EXCEEDED" });
    throw error;
  }

  if (input.environment === "production") {
    const prod = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM deployments d
       JOIN services s ON s.id = d.service_id
       WHERE s.owner_team_id = $1
         AND d.environment = 'production'
         AND d.created_at >= now() - interval '1 hour'`,
      [input.teamId],
    );
    if (prod.rows[0]!.count >= row.max_production_deploys_per_hour) {
      const error = new Error(`Production deployment quota exceeded (${prod.rows[0]!.count}/${row.max_production_deploys_per_hour} per hour).`);
      Object.assign(error, { statusCode: 429, code: "PRODUCTION_DEPLOY_QUOTA_EXCEEDED" });
      throw error;
    }
  }
}
