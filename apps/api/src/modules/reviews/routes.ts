import {
  REVIEW_JOB_NAME,
  createReviewSchema,
  reviewFindingSchema,
  reviewParamsSchema,
  roomIdParamsSchema,
  type ReviewDto,
  type ReviewFinding,
} from "@codehive/contracts";
import { hashCode } from "@codehive/contracts/hash";
import { prisma, type Review } from "@codehive/db";
import type { FastifyInstance } from "fastify";

import { authenticate, requireAuth } from "../../lib/auth-guard.js";
import { errors, parseInput } from "../../lib/errors.js";
import { getReviewQueue } from "../../lib/queues.js";
import { jobRateLimit, readRateLimit } from "../../lib/rate-limits.js";
import { requireRoomMember } from "../rooms/policy.js";

const RECENT_LIMIT = 20;

function parseStoredFindings(value: unknown): ReviewFinding[] | null {
  if (value === null || value === undefined) {
    return null;
  }

  const parsed = reviewFindingSchema.array().safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function serializeReview(review: Review): ReviewDto {
  return {
    id: review.id,
    roomId: review.roomId,
    userId: review.userId,
    language: review.language,
    code: review.code,
    codeHash: review.codeHash,
    status: review.status,
    summary: review.summary,
    findings: parseStoredFindings(review.findings),
    error: review.error,
    createdAt: review.createdAt.toISOString(),
    startedAt: review.startedAt?.toISOString() ?? null,
    finishedAt: review.finishedAt?.toISOString() ?? null,
  };
}

/**
 * AI review endpoints. Reviews are queued for the worker, which calls Groq.
 * Completed reviews are cached per room + language + code hash so identical
 * code is never sent to the model twice.
 */
export async function reviewRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/:roomId/reviews", { config: jobRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    const access = await requireRoomMember(auth.user.id, roomId);

    if (!access.canReview) {
      throw errors.forbidden("Viewers cannot request AI reviews in this room");
    }

    const input = parseInput(createReviewSchema, request.body);
    const codeHash = hashCode(input.language, input.code);

    const cached = await prisma.review.findFirst({
      where: { roomId, language: input.language, codeHash, status: "COMPLETED" },
      orderBy: { finishedAt: "desc" },
    });

    if (cached) {
      return reply.send({ review: serializeReview(cached), cached: true });
    }

    const review = await prisma.review.create({
      data: {
        roomId,
        userId: auth.user.id,
        language: input.language,
        code: input.code,
        codeHash,
      },
    });

    try {
      await getReviewQueue().add(REVIEW_JOB_NAME, { reviewId: review.id }, { jobId: review.id });
    } catch (error) {
      request.log.error({ err: error, reviewId: review.id }, "Failed to enqueue review");
      await prisma.review.update({
        where: { id: review.id },
        data: {
          status: "FAILED",
          error: "The review queue is temporarily unavailable. Please try again.",
          finishedAt: new Date(),
        },
      });
      throw errors.serviceUnavailable(
        "QUEUE_UNAVAILABLE",
        "The review queue is temporarily unavailable",
      );
    }

    return reply.status(202).send({ review: serializeReview(review), cached: false });
  });

  app.get("/:roomId/reviews", { config: readRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    await requireRoomMember(auth.user.id, roomId);

    const reviews = await prisma.review.findMany({
      where: { roomId },
      orderBy: { createdAt: "desc" },
      take: RECENT_LIMIT,
    });

    return reply.send({ reviews: reviews.map(serializeReview) });
  });

  app.get("/:roomId/reviews/:reviewId", { config: readRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId, reviewId } = parseInput(reviewParamsSchema, request.params);
    await requireRoomMember(auth.user.id, roomId);

    const review = await prisma.review.findFirst({
      where: { id: reviewId, roomId },
    });

    if (!review) {
      throw errors.notFound("Review not found");
    }

    return reply.send({ review: serializeReview(review) });
  });
}
