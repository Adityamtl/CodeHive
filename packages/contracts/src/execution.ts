import { z } from "zod";

import { languageSchema } from "./languages.js";

export const EXECUTION_QUEUE_NAME = "executions";
export const EXECUTION_JOB_NAME = "run";

export const EXECUTION_STATUSES = [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "TIMED_OUT",
  "CANCELLED",
] as const;
export const executionStatusSchema = z.enum(EXECUTION_STATUSES);
export type ExecutionStatus = z.infer<typeof executionStatusSchema>;

export const CODE_MAX_LENGTH = 100_000;
export const STDIN_MAX_LENGTH = 10_000;

export const createExecutionSchema = z.object({
  language: languageSchema,
  code: z
    .string()
    .min(1, "Code is required")
    .max(CODE_MAX_LENGTH, `Code must be at most ${CODE_MAX_LENGTH} characters`)
    .refine((value) => value.trim().length > 0, "Code is required"),
  stdin: z
    .string()
    .max(STDIN_MAX_LENGTH, `stdin must be at most ${STDIN_MAX_LENGTH} characters`)
    .optional()
    .default(""),
});
export type CreateExecutionInput = z.infer<typeof createExecutionSchema>;

export const executionParamsSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
  executionId: z.string().trim().min(1).max(64),
});
export type ExecutionParams = z.infer<typeof executionParamsSchema>;

export interface ExecutionJobData {
  executionId: string;
}

export interface ExecutionDto {
  id: string;
  roomId: string;
  userId: string;
  language: string;
  code: string;
  stdin: string;
  status: ExecutionStatus;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  exitCode: number | null;
  durationMs: number | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
