import { config as loadDotenv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
  WEB_ORIGIN: z.string().url(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_ORIGIN: z.string().url(),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  COLLAB_TICKET_SECRET: z.string().min(32, "COLLAB_TICKET_SECRET must be at least 32 characters"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().url(),
  GITHUB_CLIENT_ID: optionalString,
  GITHUB_CLIENT_SECRET: optionalString,
  PISTON_URL: z.string().url(),
  GROQ_API_KEY: optionalString,
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid API environment:\n${issues}`);
}

if (Boolean(parsed.data.GITHUB_CLIENT_ID) !== Boolean(parsed.data.GITHUB_CLIENT_SECRET)) {
  throw new Error(
    "GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must either both be set or both be empty",
  );
}

export const env = parsed.data;
export type ApiEnv = typeof env;

/**
 * Origins trusted for CORS and Better Auth. `WEB_ORIGIN` is authoritative; the
 * localhost/127.0.0.1 swap is included so opening the dev web app via either
 * loopback hostname works instead of failing every credentialed request.
 */
export const WEB_ORIGINS: string[] = Array.from(
  new Set([
    env.WEB_ORIGIN,
    env.WEB_ORIGIN.replace("localhost", "127.0.0.1"),
    env.WEB_ORIGIN.replace("127.0.0.1", "localhost"),
  ]),
);
