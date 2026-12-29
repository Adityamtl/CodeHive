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

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  COLLAB_PORT: z.coerce.number().int().positive().default(4001),
  COLLAB_HOST: z.string().default("0.0.0.0"),
  COLLAB_TICKET_SECRET: z.string().min(32, "COLLAB_TICKET_SECRET must be at least 32 characters"),
  DATABASE_URL: z.string().min(1),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  throw new Error(`Invalid collaboration environment:\n${issues.join("\n")}`);
}

export const env = parsed.data;
