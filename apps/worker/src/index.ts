import {
  EXECUTION_QUEUE_NAME,
  REVIEW_QUEUE_NAME,
  type ExecutionJobData,
  type ReviewJobData,
} from "@codehive/contracts";
import { prisma } from "@codehive/db";
import { Worker } from "bullmq";
import { Redis } from "ioredis";

import { env } from "./env.js";
import { logger } from "./logger.js";
import { PistonClient } from "./piston.js";
import {
  createExecutionProcessor,
  createReviewProcessor,
  type ExecutionJobResult,
  type ReviewJobResult,
} from "./processors.js";
import { CodeReviewer } from "./reviewer.js";

function createRedisConnection(name: string): Redis {
  const connection = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  connection.on("error", (error) => {
    logger.error("Redis connection error", {
      connection: name,
      reason: error instanceof Error ? error.message : String(error),
    });
  });

  return connection;
}

function attachWorkerLogging(worker: Worker, queueName: string): void {
  worker.on("completed", (job) => {
    const outcome = (job.returnvalue as { outcome?: string } | undefined)?.outcome;
    logger.info("Job completed", { queue: queueName, jobId: job.id, outcome });
  });

  worker.on("failed", (job, error) => {
    logger.error("Job attempt failed", {
      queue: queueName,
      jobId: job?.id,
      attempt: job ? job.attemptsMade + 1 : undefined,
      reason: error.message,
    });
  });

  worker.on("error", (error) => {
    logger.error("Worker error", { queue: queueName, reason: error.message });
  });
}

const executionConnection = createRedisConnection(EXECUTION_QUEUE_NAME);
const reviewConnection = createRedisConnection(REVIEW_QUEUE_NAME);

const piston = new PistonClient({
  baseUrl: env.PISTON_URL,
  requestTimeoutMs: env.PISTON_REQUEST_TIMEOUT_MS,
  runTimeoutMs: env.EXECUTION_RUN_TIMEOUT_MS,
  compileTimeoutMs: env.EXECUTION_COMPILE_TIMEOUT_MS,
});

const reviewer = new CodeReviewer({
  apiKey: env.GROQ_API_KEY,
  model: env.GROQ_MODEL,
});

const executionWorker = new Worker<ExecutionJobData, ExecutionJobResult>(
  EXECUTION_QUEUE_NAME,
  createExecutionProcessor({ piston }),
  { connection: executionConnection, concurrency: env.WORKER_CONCURRENCY },
);

const reviewWorker = new Worker<ReviewJobData, ReviewJobResult>(
  REVIEW_QUEUE_NAME,
  createReviewProcessor({ reviewer }),
  { connection: reviewConnection, concurrency: env.WORKER_CONCURRENCY },
);

attachWorkerLogging(executionWorker, EXECUTION_QUEUE_NAME);
attachWorkerLogging(reviewWorker, REVIEW_QUEUE_NAME);

logger.info("CodeHive worker started", {
  queues: [EXECUTION_QUEUE_NAME, REVIEW_QUEUE_NAME],
  concurrency: env.WORKER_CONCURRENCY,
  pistonUrl: env.PISTON_URL,
  reviewModel: reviewer.model,
  reviewConfigured: reviewer.isConfigured,
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.info("Shutting down worker", { signal });

  try {
    await Promise.allSettled([executionWorker.close(), reviewWorker.close()]);
    await Promise.allSettled([executionConnection.quit(), reviewConnection.quit()]);
    await prisma.$disconnect();
  } catch (error) {
    logger.error("Error during shutdown", {
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
