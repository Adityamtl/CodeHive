import { z } from "zod";

import { CODE_MAX_LENGTH } from "./execution.js";
import { languageSchema } from "./languages.js";

export const REVIEW_QUEUE_NAME = "reviews";
export const REVIEW_JOB_NAME = "review";

export const REVIEW_STATUSES = ["QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const createReviewSchema = z.object({
  language: languageSchema,
  code: z
    .string()
    .min(1, "Code is required")
    .max(CODE_MAX_LENGTH, `Code must be at most ${CODE_MAX_LENGTH} characters`)
    .refine((value) => value.trim().length > 0, "Code is required"),
});
export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const reviewParamsSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
  reviewId: z.string().trim().min(1).max(64),
});
export type ReviewParams = z.infer<typeof reviewParamsSchema>;

export const REVIEW_SEVERITIES = ["error", "warning", "info"] as const;
export const reviewSeveritySchema = z.enum(REVIEW_SEVERITIES);
export type ReviewSeverity = z.infer<typeof reviewSeveritySchema>;

export const reviewFindingSchema = z.object({
  severity: reviewSeveritySchema,
  title: z.string().trim().min(1).max(160),
  detail: z.string().trim().min(1).max(2000),
  line: z.number().int().positive().nullable().optional(),
  suggestion: z.string().trim().max(2000).nullable().optional(),
});
export type ReviewFinding = z.infer<typeof reviewFindingSchema>;

export const reviewOutputSchema = z.object({
  summary: z.string().trim().min(1).max(4000),
  findings: z.array(reviewFindingSchema).max(20),
});
export type ReviewOutput = z.infer<typeof reviewOutputSchema>;

export interface ReviewJobData {
  reviewId: string;
}

export interface ReviewDto {
  id: string;
  roomId: string;
  userId: string;
  language: string;
  code: string;
  codeHash: string;
  status: ReviewStatus;
  summary: string | null;
  findings: ReviewFinding[] | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
