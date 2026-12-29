import type {
  ExecutionJobData,
  ExecutionStatus,
  LanguageId,
  ReviewJobData,
  ReviewOutput,
  ReviewStatus,
} from "@codehive/contracts";
import { prisma } from "@codehive/db";
import type { Job } from "bullmq";

import { logger, type ProcessorLogger } from "./logger.js";
import { PistonError, type PistonExecutor } from "./piston.js";
import { ReviewError, type ReviewGenerator } from "./reviewer.js";

const TERMINAL_EXECUTION_STATUSES: ReadonlySet<ExecutionStatus> = new Set([
  "COMPLETED",
  "FAILED",
  "TIMED_OUT",
  "CANCELLED",
]);

const TERMINAL_REVIEW_STATUSES: ReadonlySet<ReviewStatus> = new Set([
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

export type ExecutionJobOutcome = "COMPLETED" | "FAILED" | "TIMED_OUT" | "SKIPPED";

export interface ExecutionJobResult {
  executionId: string;
  outcome: ExecutionJobOutcome;
}

export type ReviewJobOutcome = "COMPLETED" | "FAILED" | "SKIPPED";

export interface ReviewJobResult {
  reviewId: string;
  outcome: ReviewJobOutcome;
}

export interface ExecutionProcessorDeps {
  piston: PistonExecutor;
  logger?: ProcessorLogger;
}

export interface ReviewProcessorDeps {
  reviewer: ReviewGenerator;
  logger?: ProcessorLogger;
}

export type ExecutionProcessor = (job: Job<ExecutionJobData>) => Promise<ExecutionJobResult>;
export type ReviewProcessor = (job: Job<ReviewJobData>) => Promise<ReviewJobResult>;

function isFinalAttempt(job: Job): boolean {
  // `attemptsMade` counts attempts that have already finished, so during the
  // first attempt it is 0.
  return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function executionFailureMessage(error: unknown): string {
  if (error instanceof PistonError) {
    switch (error.kind) {
      case "unavailable":
        return "The code runner is temporarily unavailable. Please try again shortly.";
      case "timeout":
        return "The code runner did not respond in time. Please try again.";
      case "rejected":
        return `The code runner rejected this request: ${error.message}`;
      case "invalid_response":
        return "The code runner returned an invalid response. Please try again.";
    }
  }

  return "Execution failed because of an unexpected server error.";
}

export function reviewFailureMessage(error: unknown): string {
  if (error instanceof ReviewError) {
    switch (error.kind) {
      case "not_configured":
        return error.message;
      case "rate_limited":
        return "The AI review service is busy right now. Please try again later.";
      case "unavailable":
        return "The AI review service is temporarily unavailable. Please try again shortly.";
      case "invalid_output":
        return "The AI review service returned an invalid response. Please try again.";
    }
  }

  return "AI review failed because of an unexpected server error.";
}

/**
 * Builds the BullMQ processor for `executions`. The database row created by
 * the API is the source of truth: the processor reloads it, skips rows that
 * are already terminal, and records the Piston outcome.
 *
 * Transient runner failures are rethrown so BullMQ can retry the job, but only
 * while attempts remain. On the final attempt (or for non-retryable failures)
 * the row is marked FAILED with a safe, user-facing message and the job
 * resolves so BullMQ does not keep retrying it.
 */
export function createExecutionProcessor(deps: ExecutionProcessorDeps): ExecutionProcessor {
  const log = deps.logger ?? logger;

  return async function processExecution(job: Job<ExecutionJobData>): Promise<ExecutionJobResult> {
    const { executionId } = job.data;
    const execution = await prisma.execution.findUnique({ where: { id: executionId } });

    if (!execution) {
      log.warn("Skipping execution job for a missing row", { executionId, jobId: job.id });
      return { executionId, outcome: "SKIPPED" };
    }

    if (TERMINAL_EXECUTION_STATUSES.has(execution.status)) {
      log.info("Skipping execution job for a terminal row", {
        executionId,
        status: execution.status,
      });
      return { executionId, outcome: "SKIPPED" };
    }

    await prisma.execution.update({
      where: { id: executionId },
      data: { status: "RUNNING", startedAt: new Date(), error: null },
    });

    try {
      const result = await deps.piston.execute({
        language: execution.language as LanguageId,
        code: execution.code,
        stdin: execution.stdin ?? "",
      });

      await prisma.execution.update({
        where: { id: executionId },
        data: {
          status: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
          compileOutput: result.compileOutput,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          error: result.error,
          finishedAt: new Date(),
        },
      });

      log.info("Execution finished", {
        executionId,
        status: result.status,
        exitCode: result.exitCode,
        durationMs: result.durationMs,
      });

      return { executionId, outcome: result.status };
    } catch (error) {
      const retryable = error instanceof PistonError && error.retryable;
      const finalAttempt = isFinalAttempt(job);

      if (retryable && !finalAttempt) {
        await prisma.execution.update({
          where: { id: executionId },
          data: { status: "QUEUED", startedAt: null, error: null },
        });

        log.warn("Execution attempt failed; BullMQ will retry", {
          executionId,
          attempt: job.attemptsMade + 1,
          reason: describeError(error),
        });

        throw error;
      }

      const message = executionFailureMessage(error);

      await prisma.execution.update({
        where: { id: executionId },
        data: { status: "FAILED", error: message, finishedAt: new Date() },
      });

      log.error("Execution failed", {
        executionId,
        attempt: job.attemptsMade + 1,
        reason: describeError(error),
      });

      return { executionId, outcome: "FAILED" };
    }
  };
}

/**
 * Builds the BullMQ processor for `reviews`. Mirrors the execution processor's
 * lifecycle and stores validated findings as JSON on the review row.
 */
export function createReviewProcessor(deps: ReviewProcessorDeps): ReviewProcessor {
  const log = deps.logger ?? logger;

  return async function processReview(job: Job<ReviewJobData>): Promise<ReviewJobResult> {
    const { reviewId } = job.data;
    const review = await prisma.review.findUnique({ where: { id: reviewId } });

    if (!review) {
      log.warn("Skipping review job for a missing row", { reviewId, jobId: job.id });
      return { reviewId, outcome: "SKIPPED" };
    }

    if (TERMINAL_REVIEW_STATUSES.has(review.status)) {
      log.info("Skipping review job for a terminal row", {
        reviewId,
        status: review.status,
      });
      return { reviewId, outcome: "SKIPPED" };
    }

    await prisma.review.update({
      where: { id: reviewId },
      data: { status: "RUNNING", startedAt: new Date(), error: null },
    });

    try {
      const output: ReviewOutput = await deps.reviewer.review(
        review.language as LanguageId,
        review.code,
      );

      const findings = output.findings.map((finding) => ({
        severity: finding.severity,
        title: finding.title,
        detail: finding.detail,
        line: finding.line ?? null,
        suggestion: finding.suggestion ?? null,
      }));

      await prisma.review.update({
        where: { id: reviewId },
        data: {
          status: "COMPLETED",
          summary: output.summary,
          findings,
          error: null,
          finishedAt: new Date(),
        },
      });

      log.info("Review finished", { reviewId, findings: findings.length });

      return { reviewId, outcome: "COMPLETED" };
    } catch (error) {
      const retryable = error instanceof ReviewError && error.retryable;
      const finalAttempt = isFinalAttempt(job);

      if (retryable && !finalAttempt) {
        await prisma.review.update({
          where: { id: reviewId },
          data: { status: "QUEUED", startedAt: null, error: null },
        });

        log.warn("Review attempt failed; BullMQ will retry", {
          reviewId,
          attempt: job.attemptsMade + 1,
          reason: describeError(error),
        });

        throw error;
      }

      const message = reviewFailureMessage(error);

      await prisma.review.update({
        where: { id: reviewId },
        data: { status: "FAILED", error: message, finishedAt: new Date() },
      });

      log.error("Review failed", {
        reviewId,
        attempt: job.attemptsMade + 1,
        reason: describeError(error),
      });

      return { reviewId, outcome: "FAILED" };
    }
  };
}
