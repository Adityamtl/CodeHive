import path from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, "../../../.env");
loadDotenv({ path: rootEnvPath, quiet: true });

process.env.NODE_ENV = "test";
process.env.API_ORIGIN ??= "http://localhost:4000";
process.env.BETTER_AUTH_URL ??= "http://localhost:4000";
process.env.WEB_ORIGIN ??= "http://localhost:3000";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
} else if (!databaseUrl.includes("codehive_test")) {
  const url = new URL(databaseUrl);
  url.pathname = "/codehive_test";
  process.env.DATABASE_URL = url.toString();
}
