import { randomBytes } from "node:crypto";

import {
  createRoomSchema,
  INVITE_CODE_LENGTH,
  joinRoomSchema,
  memberParamsSchema,
  roomIdParamsSchema,
  updateMemberRoleSchema,
  updateRoomSchema,
} from "@codehive/contracts";
import {
  COLLAB_TICKET_TTL_SECONDS,
  COLLAB_TICKET_VERSION,
  signCollabTicket,
} from "@codehive/contracts/tickets";
import { prisma, type Room, type RoomRole } from "@codehive/db";
import type { FastifyInstance, FastifyRequest } from "fastify";

import { env } from "../../env.js";
import { authenticate, requireAuth } from "../../lib/auth-guard.js";
import { errors, parseInput } from "../../lib/errors.js";
import { mutationRateLimit, readRateLimit } from "../../lib/rate-limits.js";
import { assertRoomOwner, requireRoomMember } from "./policy.js";

function generateInviteCode(): string {
  // 18 random bytes -> exactly 24 base64url characters.
  const bytes = Math.ceil((INVITE_CODE_LENGTH * 3) / 4) + 1;
  return randomBytes(bytes).toString("base64url").slice(0, INVITE_CODE_LENGTH);
}

function serializeRoom(room: Room, role: RoomRole) {
  return {
    id: room.id,
    name: room.name,
    language: room.language,
    visibility: room.visibility,
    ownerId: room.ownerId,
    role,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

const ROLE_ORDER: Record<RoomRole, number> = {
  OWNER: 0,
  EDITOR: 1,
  VIEWER: 2,
};

type RoomMemberRow = {
  id: string;
  userId: string;
  role: RoomRole;
  createdAt: Date;
  user: { id: string; name: string; image: string | null };
};

function serializeMember(membership: RoomMemberRow) {
  return {
    id: membership.id,
    userId: membership.userId,
    name: membership.user.name,
    image: membership.user.image,
    role: membership.role,
    joinedAt: membership.createdAt,
  };
}

async function roomDetailFor(userId: string, roomId: string) {
  const access = await requireRoomMember(userId, roomId);

  const memberships = await prisma.membership.findMany({
    where: { roomId },
    include: {
      user: { select: { id: true, name: true, image: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const members = memberships
    .map((membership) => serializeMember(membership))
    .sort((a, b) => {
      const roleDifference = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
      return roleDifference !== 0 ? roleDifference : a.name.localeCompare(b.name);
    });

  return {
    ...serializeRoom(access.room, access.role),
    ...(access.isOwner ? { inviteCode: access.room.inviteCode } : {}),
    members,
    capabilities: {
      canEdit: access.canEdit,
      canRun: access.canRun,
      canReview: access.canReview,
      canManage: access.canManage,
    },
  };
}

function getUserId(request: FastifyRequest): string {
  return requireAuth(request).user.id;
}

export async function roomRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/", { config: readRateLimit }, async (request, reply) => {
    const userId = getUserId(request);

    const memberships = await prisma.membership.findMany({
      where: { userId },
      include: {
        room: {
          include: {
            _count: { select: { memberships: true } },
          },
        },
      },
      orderBy: { room: { updatedAt: "desc" } },
    });

    return reply.send({
      rooms: memberships.map((membership) => ({
        ...serializeRoom(membership.room, membership.role),
        memberCount: membership.room._count.memberships,
      })),
    });
  });

  app.post("/", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const input = parseInput(createRoomSchema, request.body);

    const room = await prisma.$transaction(async (tx) => {
      const created = await tx.room.create({
        data: {
          name: input.name,
          language: input.language,
          visibility: input.visibility,
          inviteCode: generateInviteCode(),
          ownerId: userId,
        },
      });

      await tx.membership.create({
        data: {
          roomId: created.id,
          userId,
          role: "OWNER",
        },
      });

      return created;
    });

    return reply.status(201).send({ room: await roomDetailFor(userId, room.id) });
  });

  app.post("/join", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const input = parseInput(joinRoomSchema, request.body);

    const room = await prisma.room.findUnique({ where: { inviteCode: input.inviteCode } });

    if (!room) {
      throw errors.notFound("Invalid invite code");
    }

    const membership = await prisma.membership.upsert({
      where: { roomId_userId: { roomId: room.id, userId } },
      update: {},
      create: { roomId: room.id, userId, role: "EDITOR" },
    });

    return reply.send({ room: serializeRoom(room, membership.role) });
  });

  app.get("/:roomId", { config: readRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    return reply.send({ room: await roomDetailFor(userId, roomId) });
  });

  app.post("/:roomId/collab-ticket", { config: mutationRateLimit }, async (request, reply) => {
    const auth = requireAuth(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    const access = await requireRoomMember(auth.user.id, roomId);

    const expiresAtSeconds = Math.floor(Date.now() / 1000) + COLLAB_TICKET_TTL_SECONDS;
    const ticket = signCollabTicket(
      {
        v: COLLAB_TICKET_VERSION,
        roomId,
        userId: auth.user.id,
        name: auth.user.name,
        image: auth.user.image,
        role: access.role,
        exp: expiresAtSeconds,
      },
      env.COLLAB_TICKET_SECRET,
    );

    return reply.send({
      ticket,
      documentName: roomId,
      expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    });
  });

  app.patch("/:roomId", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);
    const input = parseInput(updateRoomSchema, request.body);

    const access = await requireRoomMember(userId, roomId);
    assertRoomOwner(access);

    await prisma.room.update({
      where: { id: roomId },
      data: input,
    });

    return reply.send({ room: await roomDetailFor(userId, roomId) });
  });

  app.delete("/:roomId", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    const access = await requireRoomMember(userId, roomId);
    assertRoomOwner(access);

    await prisma.room.delete({ where: { id: roomId } });
    return reply.status(204).send();
  });

  app.post("/:roomId/join", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    const room = await prisma.room.findUnique({ where: { id: roomId } });

    if (!room) {
      throw errors.notFound("Room not found");
    }

    const existing = await prisma.membership.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });

    if (existing) {
      return reply.send({ room: serializeRoom(room, existing.role) });
    }

    if (room.visibility !== "PUBLIC") {
      throw errors.forbidden("This room is invite-only");
    }

    try {
      const membership = await prisma.membership.create({
        data: { roomId, userId, role: "EDITOR" },
      });

      return reply.status(201).send({ room: serializeRoom(room, membership.role) });
    } catch (error) {
      // A simultaneous join can win the unique constraint; treat it as success.
      const membership = await prisma.membership.findUnique({
        where: { roomId_userId: { roomId, userId } },
      });

      if (membership) {
        return reply.send({ room: serializeRoom(room, membership.role) });
      }

      throw error;
    }
  });

  app.post("/:roomId/leave", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    const access = await requireRoomMember(userId, roomId);

    if (access.isOwner) {
      throw errors.conflict(
        "OWNER_CANNOT_LEAVE",
        "Transfer or delete the room instead of leaving it",
      );
    }

    await prisma.membership.delete({ where: { id: access.membership.id } });
    return reply.status(204).send();
  });

  app.post("/:roomId/invite/rotate", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    const access = await requireRoomMember(userId, roomId);
    assertRoomOwner(access);

    const updated = await prisma.room.update({
      where: { id: roomId },
      data: { inviteCode: generateInviteCode() },
      select: { inviteCode: true },
    });

    return reply.send({ inviteCode: updated.inviteCode });
  });

  app.get("/:roomId/members", { config: readRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId } = parseInput(roomIdParamsSchema, request.params);

    await requireRoomMember(userId, roomId);

    const memberships = await prisma.membership.findMany({
      where: { roomId },
      include: {
        user: { select: { id: true, name: true, image: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const members = memberships
      .map((membership) => serializeMember(membership))
      .sort((a, b) => {
        const roleDifference = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
        return roleDifference !== 0 ? roleDifference : a.name.localeCompare(b.name);
      });

    return reply.send({ members });
  });

  app.patch("/:roomId/members/:memberId", { config: mutationRateLimit }, async (request, reply) => {
    const userId = getUserId(request);
    const { roomId, memberId } = parseInput(memberParamsSchema, request.params);
    const input = parseInput(updateMemberRoleSchema, request.body);

    const access = await requireRoomMember(userId, roomId);
    assertRoomOwner(access);

    const target = await prisma.membership.findFirst({
      where: { id: memberId, roomId },
      include: {
        user: { select: { id: true, name: true, image: true } },
      },
    });

    if (!target) {
      throw errors.notFound("Member not found");
    }

    if (target.role === "OWNER") {
      throw errors.conflict("CANNOT_MODIFY_OWNER", "The room owner's role cannot be changed");
    }

    const updated = await prisma.membership.update({
      where: { id: target.id },
      data: { role: input.role },
      include: {
        user: { select: { id: true, name: true, image: true } },
      },
    });

    return reply.send({ member: serializeMember(updated) });
  });

  app.delete(
    "/:roomId/members/:memberId",
    { config: mutationRateLimit },
    async (request, reply) => {
      const userId = getUserId(request);
      const { roomId, memberId } = parseInput(memberParamsSchema, request.params);

      const access = await requireRoomMember(userId, roomId);
      assertRoomOwner(access);

      const target = await prisma.membership.findFirst({
        where: { id: memberId, roomId },
      });

      if (!target) {
        throw errors.notFound("Member not found");
      }

      if (target.role === "OWNER") {
        throw errors.conflict("CANNOT_REMOVE_OWNER", "The room owner cannot be removed");
      }

      await prisma.membership.delete({ where: { id: target.id } });
      return reply.status(204).send();
    },
  );
}
