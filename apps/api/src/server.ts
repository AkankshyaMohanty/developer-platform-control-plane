import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { pool } from "@forgeflow/database";
import { authRoutes } from "./routes/auth.js";
import { serviceRoutes } from "./routes/services.js";
import { deploymentRoutes } from "./routes/deployments.js";
import { auditRoutes } from "./routes/audit.js";
import { demoProcessorRoutes } from "./routes/demoProcessor.js";
import Fastify, { type FastifyError } from "fastify";

const app = Fastify({ logger: true, requestIdHeader: "x-request-id" });

await app.register(cors, {
  origin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
});
await app.register(jwt, {
  secret: process.env.JWT_SECRET ?? "dev-only-secret-change-me",
});

// In-memory rate limiting keeps the free portfolio deployment dependency-free.
// A production multi-instance deployment should use a shared rate-limit store.
await app.register(rateLimit, {
  max: 100,
  timeWindow: "1 minute",
});

await app.register(swagger, {
  openapi: {
    info: {
      title: "ForgeFlow API",
      version: "0.1.3",
      description:
        "Self-service developer platform control plane with a free-tier HTTP queue processor.",
    },
  },
});
await app.register(swaggerUi, { routePrefix: "/docs" });

app.get("/health", async () => {
  const db = await pool.query("SELECT 1 AS ok");
  return {
    status: "ok",
    postgres: db.rows[0]?.ok === 1,
    mode: "free-tier-demo",
  };
});

await app.register(authRoutes);
await app.register(serviceRoutes);
await app.register(deploymentRoutes);
await app.register(auditRoutes);
await app.register(demoProcessorRoutes);

app.setErrorHandler((error: FastifyError, request, reply) => {
  request.log.error(error);
  const statusCode =
    typeof error.statusCode === "number" ? error.statusCode : 500;
  return reply.code(statusCode).send({
    code:
      typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : statusCode >= 500
          ? "INTERNAL_ERROR"
          : "REQUEST_FAILED",
    message: statusCode >= 500 ? "Unexpected server error." : error.message,
  });
});

const port = Number(process.env.PORT ?? process.env.API_PORT ?? 3000);
await app.listen({ host: "0.0.0.0", port });

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
