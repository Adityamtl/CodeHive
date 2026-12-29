import { prisma } from "@codehive/db";

import { env } from "./env.js";
import { createCollabServer } from "./server.js";

const server = createCollabServer();
await server.listen(env.COLLAB_PORT);
console.log(`[collab] Hocuspocus listening on ${env.COLLAB_HOST}:${env.COLLAB_PORT}`);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[collab] ${signal} received, flushing documents`);

  try {
    await server.destroy();
    await prisma.$disconnect();
    process.exit(0);
  } catch (error) {
    console.error("[collab] graceful shutdown failed", error);
    process.exit(1);
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
