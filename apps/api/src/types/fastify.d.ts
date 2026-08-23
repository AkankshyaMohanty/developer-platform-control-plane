import type { AuthUser } from "@forgeflow/contracts";

declare module "fastify" {
  interface FastifyRequest { currentUser: AuthUser; }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: {
      sub: string;
      organizationId: string;
      teamId: string | null;
      email: string;
      name: string;
      role: AuthUser["role"];
    };
    user: {
      sub: string;
      organizationId: string;
      teamId: string | null;
      email: string;
      name: string;
      role: AuthUser["role"];
    };
  }
}
