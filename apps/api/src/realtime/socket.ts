import {
  sendMessageSchema,
  socketRoomSchema,
  type ChatMessage,
  type PresenceUpdate,
  type PresenceUser,
  type RealtimeError,
  type RoomJoined,
  type SocketAckWith,
} from "@codehive/contracts";
import { prisma } from "@codehive/db";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";

import { auth } from "../auth.js";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { findRoomAccess } from "../modules/rooms/policy.js";
import type { AuthContext } from "../types/auth.js";

type AckResult<T extends object = object> = SocketAckWith<T>;

interface ClientToServerEvents {
  "room:join": (
    payload: { roomId: string },
    ack?: (result: AckResult<{ users?: PresenceUser[] }>) => void,
  ) => void;
  "room:leave": (payload: { roomId: string }, ack?: (result: AckResult) => void) => void;
  "message:send": (
    payload: { roomId: string; body: string },
    ack?: (result: AckResult<{ message?: ChatMessage }>) => void,
  ) => void;
}

interface ServerToClientEvents {
  "room:joined": (payload: RoomJoined) => void;
  "room:error": (payload: RealtimeError) => void;
  "message:created": (payload: ChatMessage) => void;
  "presence:update": (payload: PresenceUpdate) => void;
}

type InterServerEvents = Record<string, never>;

interface SocketData {
  auth: AuthContext;
}

type CodeHiveSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

type CodeHiveIo = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

const roomChannel = (roomId: string) => `room:${roomId}`;

const MESSAGE_RATE_LIMIT = 8;
const MESSAGE_RATE_WINDOW_MS = 10_000;

function toRealtimeError(error: unknown): RealtimeError {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message };
  }

  return { code: "INTERNAL_ERROR", message: "An unexpected error occurred" };
}

function respond<T extends object>(
  ack: ((result: AckResult<T>) => void) | undefined,
  result: AckResult<T>,
): void {
  if (typeof ack === "function") {
    ack(result);
  }
}

function parseOrError<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  input: unknown,
): { ok: true; data: T } | { ok: false; error: RealtimeError } {
  const parsed = schema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "payload"}: ${issue.message}`)
          .join("; "),
      },
    };
  }

  return { ok: true, data: parsed.data };
}

export function attachRealtime(app: FastifyInstance): CodeHiveIo {
  const io: CodeHiveIo = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(app.server as HttpServer, {
    cors: {
      origin: env.WEB_ORIGIN,
      credentials: true,
    },
  });

  // Presence is ephemeral: roomId -> socketId -> user. Durable membership and
  // chat live in PostgreSQL and are re-checked on every privileged action.
  const presence = new Map<string, Map<string, PresenceUser>>();
  const messageTimestamps = new Map<string, number[]>();

  function usersInRoom(roomId: string): PresenceUser[] {
    const roomPresence = presence.get(roomId);

    if (!roomPresence) {
      return [];
    }

    const byUser = new Map<string, PresenceUser>();
    for (const user of roomPresence.values()) {
      byUser.set(user.userId, user);
    }

    return [...byUser.values()];
  }

  function broadcastPresence(roomId: string): void {
    io.to(roomChannel(roomId)).emit("presence:update", {
      roomId,
      users: usersInRoom(roomId),
    });
  }

  function addPresence(roomId: string, socket: CodeHiveSocket): void {
    let roomPresence = presence.get(roomId);
    if (!roomPresence) {
      roomPresence = new Map();
      presence.set(roomId, roomPresence);
    }

    roomPresence.set(socket.id, {
      userId: socket.data.auth.user.id,
      name: socket.data.auth.user.name,
      image: socket.data.auth.user.image,
    });
  }

  function removePresence(socketId: string): string[] {
    const leftRooms: string[] = [];

    for (const [roomId, roomPresence] of presence) {
      if (roomPresence.delete(socketId)) {
        leftRooms.push(roomId);
      }

      if (roomPresence.size === 0) {
        presence.delete(roomId);
      }
    }

    return leftRooms;
  }

  function isMessageRateLimited(socketId: string): boolean {
    const now = Date.now();
    const recent = (messageTimestamps.get(socketId) ?? []).filter(
      (timestamp) => now - timestamp < MESSAGE_RATE_WINDOW_MS,
    );

    if (recent.length >= MESSAGE_RATE_LIMIT) {
      messageTimestamps.set(socketId, recent);
      return true;
    }

    recent.push(now);
    messageTimestamps.set(socketId, recent);
    return false;
  }

  io.use(async (socket, next) => {
    try {
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(socket.handshake.headers),
      });

      if (!session) {
        next(new Error("UNAUTHORIZED"));
        return;
      }

      const user = session.user as typeof session.user & { isAnonymous?: boolean };
      socket.data.auth = {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image ?? null,
          isAnonymous: Boolean(user.isAnonymous),
        },
        session: {
          id: session.session.id,
          userId: session.session.userId,
          expiresAt: session.session.expiresAt,
        },
      };

      next();
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    socket.on("room:join", async (payload, ack) => {
      try {
        const parsed = parseOrError(socketRoomSchema, payload);
        if (!parsed.ok) {
          socket.emit("room:error", parsed.error);
          respond(ack, { ok: false, error: parsed.error });
          return;
        }

        const { roomId } = parsed.data;
        const access = await findRoomAccess(socket.data.auth.user.id, roomId);

        if (!access) {
          const error: RealtimeError = { code: "NOT_FOUND", message: "Room not found" };
          socket.emit("room:error", error);
          respond(ack, { ok: false, error });
          return;
        }

        await socket.join(roomChannel(roomId));
        addPresence(roomId, socket);

        const users = usersInRoom(roomId);
        socket.emit("room:joined", { roomId, users });
        broadcastPresence(roomId);
        respond(ack, { ok: true, users });
      } catch (error) {
        const realtimeError = toRealtimeError(error);
        socket.emit("room:error", realtimeError);
        respond(ack, { ok: false, error: realtimeError });
      }
    });

    socket.on("room:leave", async (payload, ack) => {
      const parsed = parseOrError(socketRoomSchema, payload);
      if (!parsed.ok) {
        socket.emit("room:error", parsed.error);
        respond(ack, { ok: false, error: parsed.error });
        return;
      }

      const { roomId } = parsed.data;
      await socket.leave(roomChannel(roomId));

      const roomPresence = presence.get(roomId);
      roomPresence?.delete(socket.id);
      if (roomPresence && roomPresence.size === 0) {
        presence.delete(roomId);
      }

      broadcastPresence(roomId);
      respond(ack, { ok: true });
    });

    socket.on("message:send", async (payload, ack) => {
      try {
        const parsed = parseOrError(sendMessageSchema, payload);
        if (!parsed.ok) {
          socket.emit("room:error", parsed.error);
          respond(ack, { ok: false, error: parsed.error });
          return;
        }

        if (isMessageRateLimited(socket.id)) {
          const error: RealtimeError = {
            code: "RATE_LIMITED",
            message: "You are sending messages too quickly",
          };
          socket.emit("room:error", error);
          respond(ack, { ok: false, error });
          return;
        }

        const { roomId, body } = parsed.data;
        const access = await findRoomAccess(socket.data.auth.user.id, roomId);

        if (!access) {
          const error: RealtimeError = { code: "NOT_FOUND", message: "Room not found" };
          socket.emit("room:error", error);
          respond(ack, { ok: false, error });
          return;
        }

        const created = await prisma.message.create({
          data: {
            roomId,
            userId: socket.data.auth.user.id,
            body,
          },
          include: {
            user: { select: { id: true, name: true, image: true } },
          },
        });

        const message: ChatMessage = {
          id: created.id,
          roomId: created.roomId,
          body: created.body,
          createdAt: created.createdAt.toISOString(),
          author: {
            id: created.user.id,
            name: created.user.name,
            image: created.user.image,
          },
        };

        io.to(roomChannel(roomId)).emit("message:created", message);

        // Make sure the sender sees it even if their socket is not in the
        // room channel (for example, REST-only clients).
        if (!socket.rooms.has(roomChannel(roomId))) {
          socket.emit("message:created", message);
        }

        respond(ack, { ok: true, message });
      } catch (error) {
        const realtimeError = toRealtimeError(error);
        socket.emit("room:error", realtimeError);
        respond(ack, { ok: false, error: realtimeError });
      }
    });

    socket.on("disconnect", () => {
      messageTimestamps.delete(socket.id);
      const leftRooms = removePresence(socket.id);

      for (const roomId of leftRooms) {
        broadcastPresence(roomId);
      }
    });
  });

  app.addHook("onClose", async () => {
    io.disconnectSockets(true);
    io.engine.close();
  });

  return io;
}
