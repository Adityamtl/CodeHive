import {
  EXECUTION_QUEUE_NAME,
  REVIEW_QUEUE_NAME,
  type ExecutionJobData,
  type ReviewJobData,
} from "@codehive/contracts";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

import { env } from "../env.js";

let connection: Redis | null = null;
let executionQueue: Queue<ExecutionJobData> | null = null;
let reviewQueue: Queue<ReviewJobData> | null = null;

/**
 * BullMQ requires a connection that never gives up on commands, because
 * blocking commands are used internally. Connections are created lazily so
 * the API can boot and serve auth/room traffic even when Redis is restarting.
 */
function getConnection(): Redis {
  if (!connection) {
    connection = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    connection.on("error", () => {
      // Errors are surfaced through the affected queue operation; swallow the
      // event so ioredis does not crash the process with an unhandled error.
    });
  }

  return connection;
}

export function getExecutionQueue(): Queue<ExecutionJobData> {
  executionQueue ??= new Queue<ExecutionJobData>(EXECUTION_QUEUE_NAME, {
    connection: getConnection(),
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "exponential", delay: 1500 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });

  return executionQueue;
}

export function getReviewQueue(): Queue<ReviewJobData> {
  reviewQueue ??= new Queue<ReviewJobData>(REVIEW_QUEUE_NAME, {
    connection: getConnection(),
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    },
  });

  return reviewQueue;
}

export async function closeQueues(): Promise<void> {
  const queues = [executionQueue, reviewQueue].filter((queue): queue is Queue => queue !== null);
  executionQueue = null;
  reviewQueue = null;

  await Promise.allSettled(queues.map((queue) => queue.close()));

  if (connection) {
    const activeConnection = connection;
    connection = null;
    activeConnection.removeAllListeners("error");
    try {
      await activeConnection.quit();
    } catch {
      activeConnection.disconnect();
    }
  }
}
