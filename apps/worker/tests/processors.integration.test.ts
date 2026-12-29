import { randomUUID } from "node:crypto";

import type { ReviewOutput } from "@codehive/contracts";
import { prisma } from "@codehive/db";
import type { Job } from "bullmq";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProcessorLogger } from "../src/logger.js";
import {
  normalizePistonResult,
  PistonError,
  type NormalizedExecutionResult,
  type PistonExecutor,
} from "../src/piston.js";
import { createExecutionProcessor, createReviewProcessor } from "../src/processors.js";
import {
  CodeReviewer,
  REVIEW_NOT_CONFIGURED_MESSAGE,
  ReviewError,
  type ReviewGenerator,
} from "../src/reviewer.js";

const silentLogger: ProcessorLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

let userId: string;
let roomId: string;

async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "User", "Verification", "Room", "RoomDocument" RESTART IDENTITY CASCADE',
  );
}

async function seedUserAndRoom(): Promise<void> {
  const user = await prisma.user.create({
    data: {
      id: `user-${randomUUID()}`,
      name: "Worker Test",
      email: `worker-${randomUUID()}@example.com`,
    },
  });

  const room = await prisma.room.create({
    data: {
      name: "Worker Room",
      inviteCode: `invite-${randomUUID()}`,
      ownerId: user.id,
    },
  });

  userId = user.id;
  roomId = room.id;
}

type ExecutionStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "TIMED_OUT" | "CANCELLED";
type ReviewStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

function createExecutionRow(
  overrides: Partial<{
    language: string;
    code: string;
    stdin: string | null;
    status: ExecutionStatus;
  }> = {},
) {
  return prisma.execution.create({
    data: {
      roomId,
      userId,
      language: "javascript",
      code: "console.log(42);",
      stdin: "",
      ...overrides,
    },
  });
}

function createReviewRow(
  overrides: Partial<{
    language: string;
    code: string;
    status: ReviewStatus;
    summary: string | null;
  }> = {},
) {
  const code = overrides.code ?? "function add(a, b) { return a + b; }";

  return prisma.review.create({
    data: {
      roomId,
      userId,
      language: "javascript",
      code,
      codeHash: `hash-${randomUUID()}`,
      status: "QUEUED",
      ...overrides,
    },
  });
}

function fakeJob<T>(data: T, attemptsMade = 0, attempts: number | null = 2): Job<T> {
  return {
    id: `job-${randomUUID()}`,
    name: "test",
    data,
    attemptsMade,
    opts: attempts === null ? {} : { attempts },
  } as unknown as Job<T>;
}

const completedResult: NormalizedExecutionResult = {
  status: "COMPLETED",
  stdout: "42\n",
  stderr: "",
  compileOutput: null,
  exitCode: 0,
  durationMs: 12,
  error: null,
};

function createFakePiston() {
  const execute = vi.fn<PistonExecutor["execute"]>(async () => completedResult);
  return { piston: { execute } satisfies PistonExecutor, execute };
}

describe("execution processor", () => {
  beforeEach(async () => {
    await resetDatabase();
    await seedUserAndRoom();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("runs a queued execution and stores the normalized Piston result", async () => {
    const row = await createExecutionRow({
      language: "python",
      code: "import sys\nprint(sys.stdin.read())",
      stdin: "hello\n",
    });
    const { piston, execute } = createFakePiston();
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    const result = await process(fakeJob({ executionId: row.id }));

    expect(result).toEqual({ executionId: row.id, outcome: "COMPLETED" });
    expect(execute).toHaveBeenCalledWith({
      language: "python",
      code: "import sys\nprint(sys.stdin.read())",
      stdin: "hello\n",
    });

    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored).toMatchObject({
      status: "COMPLETED",
      stdout: "42\n",
      stderr: "",
      compileOutput: null,
      exitCode: 0,
      durationMs: 12,
      error: null,
    });
    expect(stored.startedAt).toBeInstanceOf(Date);
    expect(stored.finishedAt).toBeInstanceOf(Date);
  });

  it("persists FAILED compile results and TIMED_OUT results returned by the runner", async () => {
    const compileFailure = {
      status: "FAILED",
      stdout: null,
      stderr: null,
      compileOutput: "main.ts(1,7): error TS2322\n",
      exitCode: 2,
      durationMs: 700,
      error: "Compilation failed",
    } satisfies NormalizedExecutionResult;

    const timedOut = normalizePistonResult({
      run: {
        signal: "SIGKILL",
        stdout: "partial",
        stderr: "",
        code: null,
        status: "TO",
        message: "Time limit exceeded (wall clock)",
        wall_time: 1_100,
      },
    });

    const compileRow = await createExecutionRow({ language: "typescript" });
    const timeoutRow = await createExecutionRow({ code: "while (true) {}" });
    const { piston, execute } = createFakePiston();
    execute.mockResolvedValueOnce(compileFailure).mockResolvedValueOnce(timedOut);
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    await expect(process(fakeJob({ executionId: compileRow.id }))).resolves.toEqual({
      executionId: compileRow.id,
      outcome: "FAILED",
    });
    await expect(process(fakeJob({ executionId: timeoutRow.id }))).resolves.toEqual({
      executionId: timeoutRow.id,
      outcome: "TIMED_OUT",
    });

    const storedCompile = await prisma.execution.findUniqueOrThrow({
      where: { id: compileRow.id },
    });
    expect(storedCompile).toMatchObject({
      status: "FAILED",
      stdout: null,
      stderr: null,
      compileOutput: "main.ts(1,7): error TS2322\n",
      exitCode: 2,
      durationMs: 700,
      error: "Compilation failed",
    });
    expect(storedCompile.finishedAt).toBeInstanceOf(Date);

    const storedTimeout = await prisma.execution.findUniqueOrThrow({
      where: { id: timeoutRow.id },
    });
    expect(storedTimeout).toMatchObject({
      status: "TIMED_OUT",
      stdout: "partial",
      stderr: "",
      compileOutput: null,
      exitCode: null,
      durationMs: 1_100,
      error: "Time limit exceeded (wall clock)",
    });
    expect(storedTimeout.finishedAt).toBeInstanceOf(Date);
  });

  it("re-runs a stale RUNNING row left behind by a crashed worker", async () => {
    const staleStartedAt = new Date(Date.now() - 60_000);
    const row = await createExecutionRow({ status: "RUNNING" });
    await prisma.execution.update({
      where: { id: row.id },
      data: { startedAt: staleStartedAt },
    });

    const { piston } = createFakePiston();
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    const result = await process(fakeJob({ executionId: row.id }));

    expect(result.outcome).toBe("COMPLETED");
    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("COMPLETED");
    expect(stored.startedAt!.getTime()).toBeGreaterThan(staleStartedAt.getTime());
  });

  it("skips terminal rows and missing rows without calling Piston", async () => {
    const terminal = await createExecutionRow({ status: "COMPLETED" });
    const { piston, execute } = createFakePiston();
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    await expect(process(fakeJob({ executionId: terminal.id }, 0, 2))).resolves.toEqual({
      executionId: terminal.id,
      outcome: "SKIPPED",
    });
    await expect(process(fakeJob({ executionId: "missing-execution" }, 0, 2))).resolves.toEqual({
      executionId: "missing-execution",
      outcome: "SKIPPED",
    });

    expect(execute).not.toHaveBeenCalled();
    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: terminal.id } });
    expect(stored.status).toBe("COMPLETED");
    expect(stored.finishedAt).toBeNull();
  });

  it("retries transient Piston failures while attempts remain, then marks the row FAILED", async () => {
    const row = await createExecutionRow();
    const { piston, execute } = createFakePiston();
    execute.mockRejectedValue(
      new PistonError("unavailable", "Could not reach the Piston code runner"),
    );
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    await expect(process(fakeJob({ executionId: row.id }, 0, 2))).rejects.toBeInstanceOf(
      PistonError,
    );

    const afterFirstAttempt = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(afterFirstAttempt).toMatchObject({
      status: "QUEUED",
      startedAt: null,
      finishedAt: null,
      error: null,
    });

    await expect(process(fakeJob({ executionId: row.id }, 1, 2))).resolves.toEqual({
      executionId: row.id,
      outcome: "FAILED",
    });

    const afterFinalAttempt = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(afterFinalAttempt.status).toBe("FAILED");
    expect(afterFinalAttempt.error).toBe(
      "The code runner is temporarily unavailable. Please try again shortly.",
    );
    expect(afterFinalAttempt.finishedAt).toBeInstanceOf(Date);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("treats Piston request timeouts as retryable", async () => {
    const row = await createExecutionRow();
    const { piston, execute } = createFakePiston();
    execute.mockRejectedValue(new PistonError("timeout", "Piston did not respond within 25000ms"));
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    await expect(process(fakeJob({ executionId: row.id }, 0, 2))).rejects.toBeInstanceOf(
      PistonError,
    );
    await expect(process(fakeJob({ executionId: row.id }, 1, 2))).resolves.toMatchObject({
      outcome: "FAILED",
    });

    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.error).toBe("The code runner did not respond in time. Please try again.");
  });

  it("does not retry permanent Piston rejections", async () => {
    const row = await createExecutionRow();
    const { piston, execute } = createFakePiston();
    execute.mockRejectedValue(
      new PistonError(
        "rejected",
        "Piston rejected the execution request (400): language not found",
      ),
    );
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    const result = await process(fakeJob({ executionId: row.id }, 0, 2));

    expect(result).toEqual({ executionId: row.id, outcome: "FAILED" });
    expect(execute).toHaveBeenCalledTimes(1);

    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe(
      "The code runner rejected this request: Piston rejected the execution request (400): language not found",
    );
  });

  it("fails without throwing when no retry attempts are configured", async () => {
    const row = await createExecutionRow();
    const { piston } = createFakePiston();
    vi.mocked(piston.execute).mockRejectedValue(
      new PistonError("unavailable", "Could not reach the Piston code runner"),
    );
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    await expect(process(fakeJob({ executionId: row.id }, 0, null))).resolves.toEqual({
      executionId: row.id,
      outcome: "FAILED",
    });

    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
  });

  it("hides unexpected internal errors behind a safe FAILED message", async () => {
    const row = await createExecutionRow();
    const { piston } = createFakePiston();
    vi.mocked(piston.execute).mockRejectedValue(new Error("secret internal detail"));
    const process = createExecutionProcessor({ piston, logger: silentLogger });

    const result = await process(fakeJob({ executionId: row.id }, 0, 2));

    expect(result.outcome).toBe("FAILED");
    const stored = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe("Execution failed because of an unexpected server error.");
  });
});

describe("review processor", () => {
  const reviewOutput: ReviewOutput = {
    summary: "The helper works for numbers but does not validate its inputs.",
    findings: [
      {
        severity: "warning",
        title: "Missing input validation",
        detail: "add() assumes both arguments are numbers.",
        line: 2,
        suggestion: "Validate or coerce inputs before adding.",
      },
      {
        severity: "info",
        title: "Missing tests",
        detail: "Add unit tests for negative numbers and zero.",
      },
    ],
  };

  function createFakeReviewer() {
    const review = vi.fn<ReviewGenerator["review"]>(async () => reviewOutput);
    return { reviewer: { review } satisfies ReviewGenerator, review };
  }

  beforeEach(async () => {
    await resetDatabase();
    await seedUserAndRoom();
  });

  it("runs a queued review and stores the summary and normalized findings", async () => {
    const row = await createReviewRow({
      language: "python",
      code: "def add(a, b):\n    return a + b\n",
    });
    const { reviewer, review } = createFakeReviewer();
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    const result = await process(fakeJob({ reviewId: row.id }));

    expect(result).toEqual({ reviewId: row.id, outcome: "COMPLETED" });
    expect(review).toHaveBeenCalledWith("python", "def add(a, b):\n    return a + b\n");

    const stored = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored).toMatchObject({
      status: "COMPLETED",
      summary: reviewOutput.summary,
      error: null,
    });
    expect(stored.findings).toEqual([
      {
        severity: "warning",
        title: "Missing input validation",
        detail: "add() assumes both arguments are numbers.",
        line: 2,
        suggestion: "Validate or coerce inputs before adding.",
      },
      {
        severity: "info",
        title: "Missing tests",
        detail: "Add unit tests for negative numbers and zero.",
        line: null,
        suggestion: null,
      },
    ]);
    expect(stored.startedAt).toBeInstanceOf(Date);
    expect(stored.finishedAt).toBeInstanceOf(Date);
  });

  it("skips terminal rows and missing rows without calling the model", async () => {
    const terminal = await createReviewRow({
      status: "COMPLETED",
      summary: "Already reviewed.",
    });
    const { reviewer, review } = createFakeReviewer();
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    await expect(process(fakeJob({ reviewId: terminal.id }, 0, 2))).resolves.toEqual({
      reviewId: terminal.id,
      outcome: "SKIPPED",
    });
    await expect(process(fakeJob({ reviewId: "missing-review" }, 0, 2))).resolves.toEqual({
      reviewId: "missing-review",
      outcome: "SKIPPED",
    });

    expect(review).not.toHaveBeenCalled();
    const stored = await prisma.review.findUniqueOrThrow({ where: { id: terminal.id } });
    expect(stored.summary).toBe("Already reviewed.");
    expect(stored.finishedAt).toBeNull();
  });

  it("fails immediately with a configuration message when GROQ_API_KEY is missing", async () => {
    const row = await createReviewRow();
    const reviewer = new CodeReviewer({});
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    const result = await process(fakeJob({ reviewId: row.id }, 0, 2));

    expect(result).toEqual({ reviewId: row.id, outcome: "FAILED" });

    const stored = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe(REVIEW_NOT_CONFIGURED_MESSAGE);
    expect(stored.error).toBe(
      "AI review is not configured on this server (GROQ_API_KEY is missing)",
    );
    expect(stored.summary).toBeNull();
    expect(stored.findings).toBeNull();
    expect(stored.finishedAt).toBeInstanceOf(Date);
  });

  it("retries transient review failures while attempts remain, then marks the row FAILED", async () => {
    const row = await createReviewRow();
    const { reviewer, review } = createFakeReviewer();
    review.mockRejectedValue(
      new ReviewError("rate_limited", "The AI review service rate limited the request"),
    );
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    await expect(process(fakeJob({ reviewId: row.id }, 0, 2))).rejects.toBeInstanceOf(ReviewError);

    const afterFirstAttempt = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(afterFirstAttempt).toMatchObject({
      status: "QUEUED",
      startedAt: null,
      finishedAt: null,
      error: null,
    });

    await expect(process(fakeJob({ reviewId: row.id }, 1, 2))).resolves.toEqual({
      reviewId: row.id,
      outcome: "FAILED",
    });

    const stored = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe("The AI review service is busy right now. Please try again later.");
    expect(stored.finishedAt).toBeInstanceOf(Date);
    expect(review).toHaveBeenCalledTimes(2);
  });

  it("does not retry invalid model output", async () => {
    const row = await createReviewRow();
    const { reviewer, review } = createFakeReviewer();
    review.mockRejectedValue(new ReviewError("invalid_output", "bad payload"));
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    const result = await process(fakeJob({ reviewId: row.id }, 0, 2));

    expect(result).toEqual({ reviewId: row.id, outcome: "FAILED" });
    expect(review).toHaveBeenCalledTimes(1);

    const stored = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe(
      "The AI review service returned an invalid response. Please try again.",
    );
  });

  it("hides unexpected internal errors behind a safe FAILED message", async () => {
    const row = await createReviewRow();
    const { reviewer } = createFakeReviewer();
    vi.mocked(reviewer.review).mockRejectedValue(new Error("secret internal detail"));
    const process = createReviewProcessor({ reviewer, logger: silentLogger });

    const result = await process(fakeJob({ reviewId: row.id }, 0, 2));

    expect(result.outcome).toBe("FAILED");
    const stored = await prisma.review.findUniqueOrThrow({ where: { id: row.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.error).toBe("AI review failed because of an unexpected server error.");
  });
});
