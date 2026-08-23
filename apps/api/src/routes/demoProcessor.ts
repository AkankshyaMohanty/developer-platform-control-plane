import type { FastifyInstance } from "fastify";
import { authenticate, requirePermission } from "../auth.js";
import { processOneQueuedEvent } from "../demoProcessor.js";

export async function demoProcessorRoutes(app: FastifyInstance) {
  app.post(
    "/demo/process-queue",
    {
      config: { rateLimit: { max: 40, timeWindow: "1 minute" } },
      preHandler: [
        async (request) => authenticate(app, request),
        requirePermission("deployment:read"),
      ],
    },
    async (request, reply) => {
      if (process.env.ENABLE_DEMO_PROCESSOR === "false") {
        return reply.code(404).send({
          code: "DEMO_PROCESSOR_DISABLED",
          message: "The free-tier HTTP queue processor is disabled.",
        });
      }

      return processOneQueuedEvent(request.currentUser);
    },
  );
}
