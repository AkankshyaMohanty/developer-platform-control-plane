import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Redis from "ioredis";
import { pool } from "@forgeflow/database";
import { authRoutes } from "./routes/auth.js";
import { serviceRoutes } from "./routes/services.js";
import { deploymentRoutes } from "./routes/deployments.js";
import { auditRoutes } from "./routes/audit.js";

const app = Fastify({ logger: true, requestIdHeader: "x-request-id" });
const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 1 });

await app.register(cors, { origin: process.env.WEB_ORIGIN ?? "http://localhost:5173" });
await app.register(jwt, { secret: process.env.JWT_SECRET ?? "dev-only-secret-change-me" });
await app.register(rateLimit, { max: 100, timeWindow: "1 minute", redis });
await app.register(swagger, { openapi: { info: { title: "ForgeFlow API", version: "0.1.0", description: "Self-service developer platform control plane." } } });
await app.register(swaggerUi, { routePrefix: "/docs" });

app.get("/health", async () => {
  const db = await pool.query("SELECT 1 AS ok");
  const redisPong = await redis.ping();
  return { status: "ok", postgres: db.rows[0]?.ok === 1, redis: redisPong === "PONG" };
});

await app.register(authRoutes);
await app.register(serviceRoutes);
await app.register(deploymentRoutes);
await app.register(auditRoutes);

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  const statusCode = typeof error.statusCode === "number" ? error.statusCode : 500;
  return reply.code(statusCode).send({
    code: typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : statusCode >= 500 ? "INTERNAL_ERROR" : "REQUEST_FAILED",
    message: statusCode >= 500 ? "Unexpected server error." : error.message,
  });
});

const port = Number(
  process.env.PORT ??
  process.env.API_PORT ??
  3000
);
await app.listen({ host: "0.0.0.0", port });

const shutdown = async () => {
  await app.close();
  await redis.quit();
  await pool.end();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
