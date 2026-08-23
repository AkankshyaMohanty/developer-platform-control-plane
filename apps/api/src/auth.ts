import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AuthUser, Role } from "@forgeflow/contracts";

export type Permission =
  | "service:create"
  | "service:read"
  | "deployment:create:nonprod"
  | "deployment:create:production"
  | "deployment:approve"
  | "deployment:read"
  | "audit:read";

const permissions: Record<Role, Permission[]> = {
  PlatformAdmin: ["service:create","service:read","deployment:create:nonprod","deployment:create:production","deployment:approve","deployment:read","audit:read"],
  TeamLead: ["service:create","service:read","deployment:create:nonprod","deployment:create:production","deployment:approve","deployment:read","audit:read"],
  Developer: ["service:read","deployment:create:nonprod","deployment:read"],
  Viewer: ["service:read","deployment:read"],
};

export function can(role: Role, permission: Permission) {
  return permissions[role].includes(permission);
}

export async function authenticate(app: FastifyInstance, request: FastifyRequest) {
  await request.jwtVerify();
  const user = request.user;
  request.currentUser = {
    id: user.sub,
    organizationId: user.organizationId,
    teamId: user.teamId,
    email: user.email,
    name: user.name,
    role: user.role,
  } satisfies AuthUser;
}

export function requirePermission(permission: Permission) {
  return async function guard(request: FastifyRequest) {
    if (!can(request.currentUser.role, permission)) {
      const error = new Error("Forbidden");
      Object.assign(error, { statusCode: 403 });
      throw error;
    }
  };
}
