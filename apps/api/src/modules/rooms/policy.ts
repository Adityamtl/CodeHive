import { prisma, type Membership, type Room, type RoomRole } from "@codehive/db";

import { errors } from "../../lib/errors.js";

export interface RoomAccess {
  room: Room;
  membership: Membership;
  role: RoomRole;
  isOwner: boolean;
  canView: boolean;
  canEdit: boolean;
  canRun: boolean;
  canReview: boolean;
  canManage: boolean;
}

/**
 * The single source of truth for room-level capabilities.
 * Any endpoint, socket handler, worker or collaboration server must derive
 * access from server-side membership, never from a role sent by the client.
 */
export function capabilitiesForRole(
  role: RoomRole,
): Pick<RoomAccess, "isOwner" | "canView" | "canEdit" | "canRun" | "canReview" | "canManage"> {
  const isOwner = role === "OWNER";
  const canEdit = isOwner || role === "EDITOR";

  return {
    isOwner,
    canView: true,
    canEdit,
    canRun: canEdit,
    canReview: canEdit,
    canManage: isOwner,
  };
}

export async function findRoomAccess(userId: string, roomId: string): Promise<RoomAccess | null> {
  const found = await prisma.room.findUnique({
    where: { id: roomId },
    include: {
      memberships: {
        where: { userId },
        take: 1,
      },
    },
  });

  if (!found) {
    return null;
  }

  const { memberships, ...room } = found;
  const membership = memberships[0];

  if (!membership) {
    return null;
  }

  return {
    room,
    membership,
    role: membership.role,
    ...capabilitiesForRole(membership.role),
  };
}

/**
 * Returns 404 for both a missing room and a non-member so private room IDs
 * cannot be enumerated.
 */
export async function requireRoomMember(userId: string, roomId: string): Promise<RoomAccess> {
  const access = await findRoomAccess(userId, roomId);

  if (!access) {
    throw errors.notFound("Room not found");
  }

  return access;
}

export function assertRoomOwner(access: RoomAccess): void {
  if (!access.canManage) {
    throw errors.forbidden("Only the room owner can perform this action");
  }
}
