import type pg from "pg";

export async function writeAudit(
  client: pg.PoolClient,
  input: {
    organizationId: string;
    actorUserId: string | null;
    action: string;
    resourceType: string;
    resourceId: string;
    metadata?: Record<string, unknown>;
  },
) {
  await client.query(
    `INSERT INTO audit_events(organization_id, actor_user_id, action, resource_type, resource_id, metadata)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [input.organizationId,input.actorUserId,input.action,input.resourceType,input.resourceId,JSON.stringify(input.metadata ?? {})],
  );
}
