import { verifyCollabTicket } from "@codehive/contracts/tickets";
import { prisma, type RoomRole } from "@codehive/db";
import { Database } from "@hocuspocus/extension-database";
import { Server } from "@hocuspocus/server";

import { env } from "./env.js";

export interface CollabContext {
  userId: string;
  roomId: string;
  role: RoomRole;
  name: string;
  image: string | null;
}

export interface CreateCollabServerOptions {
  port?: number;
  quiet?: boolean;
  debounce?: number;
  maxDebounce?: number;
  ticketSecret?: string;
}

/**
 * Yjs collaboration service.
 *
 * One Hocuspocus document maps to one room ID. Connections authenticate with a
 * short-lived signed ticket issued by the API, and membership is checked again
 * against PostgreSQL on every connect so a removed member cannot connect with
 * a ticket that was issued moments earlier. VIEWER memberships receive a
 * read-only Yjs connection; all others may write.
 */
export function createCollabServer(options: CreateCollabServerOptions = {}) {
  const ticketSecret = options.ticketSecret ?? env.COLLAB_TICKET_SECRET;

  const server = new Server<CollabContext>({
    port: options.port ?? env.COLLAB_PORT,
    address: env.COLLAB_HOST,
    stopOnSignals: false,
    quiet: options.quiet ?? env.NODE_ENV !== "development",
    debounce: options.debounce ?? 1500,
    maxDebounce: options.maxDebounce ?? 8000,
    async onAuthenticate({ token, documentName, connectionConfig, requestParameters, context }) {
      const rawToken = token || requestParameters.get("token") || "";
      const verification = verifyCollabTicket(rawToken, ticketSecret);

      if (!verification.ok) {
        throw new Error(`Unauthorized collaboration ticket: ${verification.reason}`);
      }

      const ticket = verification.payload;
      if (ticket.roomId !== documentName) {
        throw new Error("Forbidden: ticket was issued for a different room");
      }

      const membership = await prisma.membership.findUnique({
        where: { roomId_userId: { roomId: documentName, userId: ticket.userId } },
        select: { role: true },
      });

      if (!membership) {
        throw new Error("Forbidden: you are no longer a member of this room");
      }

      connectionConfig.readOnly = membership.role === "VIEWER";
      context.userId = ticket.userId;
      context.roomId = documentName;
      context.role = membership.role;
      context.name = ticket.name;
      context.image = ticket.image;
    },
    extensions: [
      new Database({
        fetch: async ({ documentName }) => {
          const document = await prisma.roomDocument.findUnique({
            where: { roomId: documentName },
            select: { state: true },
          });

          return document ? new Uint8Array(document.state) : null;
        },
        store: async ({ documentName, state }) => {
          // The room may have been deleted while the document was open; the
          // foreign key would reject the upsert, so skip it cleanly.
          const room = await prisma.room.findUnique({
            where: { id: documentName },
            select: { id: true },
          });

          if (!room) {
            return;
          }

          const bytes = Buffer.from(state);
          await prisma.roomDocument.upsert({
            where: { roomId: documentName },
            create: { roomId: documentName, state: bytes },
            update: { state: bytes },
          });
        },
      }),
    ],
  });

  return server;
}
