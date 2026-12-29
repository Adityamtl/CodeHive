import {
  EXECUTION_JOB_NAME,
  createExecutionSchema,
  executionParamsSchema,
  roomIdParamsSchema,
  type ExecutionDto,
} from "@codehive/contracts";
import { prisma, type Execution } from "@codehive/db";
import type { FastifyInstance } from "fastify";

import { authenticate, requireAuth } from "../../lib/auth-guard.js";
import { errors, parseInput } from "../../lib/errors.js";
import { getExecutionQueue } from "../../lib/queues.js";
import { jobRateLimit, readRateLimit } from "../../lib/rate-limits.js";
import { requireRoomMember } from "../rooms/policy.js";

const RECENT_LIMIT = 20;

export function serializeExecution(execution: Execution): ExecutionDto {
  return {
    id: execution.id,
    roomId: execution.roomId,
    userId: execution.userId,
    language: execution.language,
    code: execution.code,
    stdin: execution.stdin ?? "",
    status: execution.status,
    stdout: execution.stdout,
    stderr: execution.stderr,
    compileOutput: execution.compileOutput,
    exitCode: execution.exitCode,
    durationMs: execution.durationMs,
    error: execution.error,
    createdAt: execution.createdAt.toISOString(),
    startedAt: execution.startedAt?.toISOString() ?? null,
    finishedAt: execution.finishedAt?.toISOString() ?? null,
  };
}

/**
 * Code execution endpoints. They only validate membership, persist a QUEUED
 * execution and hand it to the BullMQ worker; the API never talks to Piston
 * directly.
 */
export async function executionRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/:roomId/executions", { config: jobRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    const access = await requireRoomMember(auth.user.id, roomId);

    if (!access.canRun) {
      throw errors.forbidden("Viewers cannot run code in this room");
    }

    const input = parseInput(createExecutionSchema, request.body);

    const execution = await prisma.execution.create({
      data: {
        roomId,
        userId: auth.user.id,
        language: input.language,
        code: input.code,
        stdin: input.stdin,
      },
    });

    try {
      await getExecutionQueue().add(
        EXECUTION_JOB_NAME,
        { executionId: execution.id },
        { jobId: execution.id },
      );
    } catch (error) {
      request.log.error({ err: error, executionId: execution.id }, "Failed to enqueue execution");
      await prisma.execution.update({
        where: { id: execution.id },
        data: {
          status: "FAILED",
          error: "The execution queue is temporarily unavailable. Please try again.",
          finishedAt: new Date(),
        },
      });
      throw errors.serviceUnavailable(
        "QUEUE_UNAVAILABLE",
        "The execution queue is temporarily unavailable",
      );
    }

    return reply.status(202).send({ execution: serializeExecution(execution) });
  });

  app.get("/:roomId/executions", { config: readRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    await requireRoomMember(auth.user.id, roomId);

    const executions = await prisma.execution.findMany({
      where: { roomId },
      orderBy: { createdAt: "desc" },
      take: RECENT_LIMIT,
    });

    return reply.send({ executions: executions.map(serializeExecution) });
  });

  app.get("/:roomId/executions/:executionId", { config: readRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId, executionId } = parseInput(executionParamsSchema, request.params);
    await requireRoomMember(auth.user.id, roomId);

    const execution = await prisma.execution.findFirst({
      where: { id: executionId, roomId },
    });

    if (!execution) {
      throw errors.notFound("Execution not found");
    }

    return reply.send({ execution: serializeExecution(execution) });
  });
}
