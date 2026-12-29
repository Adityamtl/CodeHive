import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { prisma } from "@codehive/db";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";

import { env, WEB_ORIGINS } from "./env.js";
import { AppError } from "./lib/errors.js";
import { closeQueues } from "./lib/queues.js";
import { authRoutes } from "./modules/auth/routes.js";
import { executionRoutes } from "./modules/executions/routes.js";
import { messageRoutes } from "./modules/messages/routes.js";
import { reviewRoutes } from "./modules/reviews/routes.js";
import { roomRoutes } from "./modules/rooms/routes.js";

export interface BuildAppOptions {
  logger?: boolean;
}

function serializeZodIssues(error: ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
    code: issue.code,
  }));
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const logger =
    options.logger ??
    (env.NODE_ENV === "test"
      ? false
      : env.NODE_ENV === "development"
        ? {
            transport: {
              target: "pino-pretty",
              options: {
                colorize: true,
                translateTime: "SYS:standard",
                ignore: "pid,hostname",
              },
            },
          }
        : true);

  const app = Fastify({
    logger,
    trustProxy: env.NODE_ENV === "production",
  });

  app.decorateRequest("auth", null);

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });

  await app.register(cors, {
    origin: WEB_ORIGINS,
    credentials: true,
  });

  await app.register(cookie);

  await app.register(rateLimit, {
    global: false,
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      });
    }

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: serializeZodIssues(error),
        },
      });
    }

    const fastifyError = error as { statusCode?: number; code?: string; message?: string };
    const statusCode =
      typeof fastifyError.statusCode === "number" &&
      fastifyError.statusCode >= 400 &&
      fastifyError.statusCode < 500
        ? fastifyError.statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, "Unhandled request error");
    }

    return reply.status(statusCode).send({
      error: {
        code: statusCode === 500 ? "INTERNAL_ERROR" : String(fastifyError.code ?? "REQUEST_ERROR"),
        message: statusCode === 500 ? "An unexpected error occurred" : (fastifyError.message ?? ""),
      },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      service: "api",
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/ready", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return reply.send({ status: "ready", database: "ok" });
    } catch {
      return reply.status(503).send({ status: "not_ready", database: "unavailable" });
    }
  });

  await app.register(authRoutes);
  await app.register(roomRoutes, { prefix: "/api/rooms" });
  await app.register(executionRoutes, { prefix: "/api/rooms" });
  await app.register(reviewRoutes, { prefix: "/api/rooms" });
  await app.register(messageRoutes, { prefix: "/api/rooms" });

  app.addHook("onClose", async () => {
    await closeQueues();
  });

  return app;
}
