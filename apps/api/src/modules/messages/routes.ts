import { roomIdParamsSchema, type ChatMessage } from "@codehive/contracts";
import { prisma } from "@codehive/db";
import type { FastifyInstance } from "fastify";

import { authenticate, requireAuth } from "../../lib/auth-guard.js";
import { parseInput } from "../../lib/errors.js";
import { readRateLimit } from "../../lib/rate-limits.js";
import { requireRoomMember } from "../rooms/policy.js";

const HISTORY_LIMIT = 50;

/**
 * Read-only chat history for a room. New messages still arrive live over
 * Socket.IO; this endpoint lets the web client hydrate the last 50 messages
 * (oldest first) whenever it opens a room.
 */
export async function messageRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/:roomId/messages", { config: readRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    await requireRoomMember(auth.user.id, roomId);

    const rows = await prisma.message.findMany({
      where: { roomId },
      include: {
        user: { select: { id: true, name: true, image: true } },
      },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
    });

    const messages: ChatMessage[] = rows.reverse().map((row) => ({
      id: row.id,
      roomId: row.roomId,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      author: {
        id: row.user.id,
        name: row.user.name,
        image: row.user.image,
      },
    }));

    return reply.send({ messages });
  });
}
