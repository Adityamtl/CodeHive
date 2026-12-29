import path from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, "../../../.env");
loadDotenv({
  path: process.env.ENV_FILE ? path.resolve(process.env.ENV_FILE) : rootEnvPath,
  quiet: true,
});

const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  PISTON_URL: z.string().url(),
  GROQ_API_KEY: optionalString,
  GROQ_MODEL: z.string().min(1).default("llama-3.3-70b-versatile"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  EXECUTION_RUN_TIMEOUT_MS: z.coerce.number().int().min(100).max(15_000).default(5000),
  EXECUTION_COMPILE_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(10_000),
  // Must stay above compile + run timeout so Piston can return its own result.
  PISTON_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(25_000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid worker environment:\n${issues}`);
}

export const env = parsed.data;
export type WorkerEnv = typeof env;
