import { prisma } from "@codehive/db";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";
import { createGuest, registerUser, resetDatabase, TestClient } from "./helpers.js";

describe("room authorization matrix", () => {
  let app: FastifyInstance;
  let anon: TestClient;
  let owner: TestClient;
  let ownerId: string;
  let guest1: TestClient;
  let guest1Id: string;
  let guest2: TestClient;
  let guest2Id: string;
  let guest3: TestClient;
  let privateRoomId: string;
  let privateInvite: string;
  let publicRoomId: string;
  let ownerMemberId: string;
  let guest1MemberId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase();

    anon = new TestClient(app, "anon");
    const ownerAccount = await registerUser(app, "Owner");
    owner = ownerAccount.client;
    ownerId = ownerAccount.userId;

    const g1 = await createGuest(app);
    guest1 = g1.client;
    guest1Id = g1.userId;

    const g2 = await createGuest(app);
    guest2 = g2.client;
    guest2Id = g2.userId;

    const g3 = await createGuest(app);
    guest3 = g3.client;

    const privateRoom = await owner.request("POST", "/api/rooms", {
      name: "Private Room",
      language: "python",
    });
    expect(privateRoom.status).toBe(201);
    privateRoomId = privateRoom.data.room.id;
    privateInvite = privateRoom.data.room.inviteCode;

    const publicRoom = await owner.request("POST", "/api/rooms", {
      name: "Public Room",
      visibility: "PUBLIC",
    });
    expect(publicRoom.status).toBe(201);
    publicRoomId = publicRoom.data.room.id;

    const ownerDetail = await owner.request("GET", `/api/rooms/${privateRoomId}`);
    ownerMemberId = ownerDetail.data.room.members.find(
      (member: { role: string }) => member.role === "OWNER",
    ).id;
  });

  describe("validation and listing", () => {
    it("rejects a blank room name with structured details", async () => {
      const response = await owner.request("POST", "/api/rooms", { name: "   " });
      expect(response.status).toBe(400);
      expect(response.data.error.code).toBe("VALIDATION_ERROR");
      expect(response.data.error.details[0].path).toBe("name");
    });

    it("rejects unsupported languages and invalid visibility", async () => {
      const badLanguage = await owner.request("POST", "/api/rooms", {
        name: "Room",
        language: "cobol",
      });
      expect(badLanguage.status).toBe(400);

      const badVisibility = await owner.request("POST", "/api/rooms", {
        name: "Room",
        visibility: "UNLISTED",
      });
      expect(badVisibility.status).toBe(400);
    });

    it("lists only rooms the caller belongs to, with member counts", async () => {
      await guest2.request("POST", `/api/rooms/${publicRoomId}/join`);

      const ownerRooms = await owner.request("GET", "/api/rooms");
      expect(ownerRooms.status).toBe(200);
      expect(ownerRooms.data.rooms).toHaveLength(2);
      const publicSummary = ownerRooms.data.rooms.find(
        (room: { id: string }) => room.id === publicRoomId,
      );
      expect(publicSummary.memberCount).toBe(2);
      expect(publicSummary.inviteCode).toBeUndefined();

      const guestRooms = await guest2.request("GET", "/api/rooms");
      expect(guestRooms.data.rooms).toHaveLength(1);
      expect(guestRooms.data.rooms[0].id).toBe(publicRoomId);
      expect(guestRooms.data.rooms[0].role).toBe("EDITOR");

      const outsiderRooms = await guest1.request("GET", "/api/rooms");
      expect(outsiderRooms.data.rooms).toEqual([]);
    });
  });

  describe("non-member isolation", () => {
    it("returns 404 for missing rooms and private rooms to non-members", async () => {
      const missing = await guest1.request("GET", "/api/rooms/does-not-exist");
      expect(missing.status).toBe(404);

      const privateRoom = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      expect(privateRoom.status).toBe(404);
      expect(privateRoom.data.error.code).toBe("NOT_FOUND");

      const publicRoom = await guest1.request("GET", `/api/rooms/${publicRoomId}`);
      expect(publicRoom.status).toBe(404);
    });

    it("rejects non-member writes, deletes, member listing and reads of members", async () => {
      const patch = await guest1.request("PATCH", `/api/rooms/${privateRoomId}`, {
        name: "Hijacked",
      });
      expect(patch.status).toBe(404);

      const remove = await guest1.request("DELETE", `/api/rooms/${privateRoomId}`);
      expect(remove.status).toBe(404);

      const members = await guest1.request("GET", `/api/rooms/${privateRoomId}/members`);
      expect(members.status).toBe(404);

      const rotate = await guest1.request("POST", `/api/rooms/${privateRoomId}/invite/rotate`);
      expect(rotate.status).toBe(404);

      const leave = await guest1.request("POST", `/api/rooms/${privateRoomId}/leave`);
      expect(leave.status).toBe(404);
    });

    it("does not leak the invite code to non-owners", async () => {
      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });

      const detail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      expect(detail.status).toBe(200);
      expect(detail.data.room.inviteCode).toBeUndefined();

      const ownerDetail = await owner.request("GET", `/api/rooms/${privateRoomId}`);
      expect(ownerDetail.data.room.inviteCode).toBe(privateInvite);

      const members = await guest1.request("GET", `/api/rooms/${privateRoomId}/members`);
      expect(members.status).toBe(200);
      expect(members.data.members).toHaveLength(2);
    });
  });

  describe("invites and joining", () => {
    it("lets an invited user join a private room as EDITOR", async () => {
      const join = await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      expect(join.status).toBe(200);
      expect(join.data.room.role).toBe("EDITOR");
      expect(join.data.room.id).toBe(privateRoomId);

      const detail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      expect(detail.data.room.role).toBe("EDITOR");
      expect(detail.data.room.capabilities).toEqual({
        canEdit: true,
        canRun: true,
        canReview: true,
        canManage: false,
      });
    });

    it("is idempotent for existing members and preserves their role", async () => {
      const ownerRejoin = await owner.request("POST", "/api/rooms/join", {
        inviteCode: privateInvite,
      });
      expect(ownerRejoin.status).toBe(200);
      expect(ownerRejoin.data.room.role).toBe("OWNER");

      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      const second = await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      expect(second.status).toBe(200);
      expect(second.data.room.role).toBe("EDITOR");

      const memberships = await prisma.membership.count({ where: { roomId: privateRoomId } });
      expect(memberships).toBe(2);
    });

    it("rejects invalid, malformed and unknown invite codes", async () => {
      const malformed = await guest1.request("POST", "/api/rooms/join", { inviteCode: "short" });
      expect(malformed.status).toBe(400);
      expect(malformed.data.error.code).toBe("VALIDATION_ERROR");

      const unknown = await guest1.request("POST", "/api/rooms/join", {
        inviteCode: "a".repeat(24),
      });
      expect(unknown.status).toBe(404);
    });

    it("blocks direct joins to private rooms but allows public rooms as EDITOR", async () => {
      const privateDirect = await guest1.request("POST", `/api/rooms/${privateRoomId}/join`);
      expect(privateDirect.status).toBe(403);
      expect(privateDirect.data.error.code).toBe("FORBIDDEN");

      const publicJoin = await guest1.request("POST", `/api/rooms/${publicRoomId}/join`);
      expect(publicJoin.status).toBe(201);
      expect(publicJoin.data.room.role).toBe("EDITOR");

      const secondJoin = await guest1.request("POST", `/api/rooms/${publicRoomId}/join`);
      expect(secondJoin.status).toBe(200);
      expect(secondJoin.data.room.role).toBe("EDITOR");

      const missing = await guest1.request("POST", "/api/rooms/does-not-exist/join");
      expect(missing.status).toBe(404);
    });

    it("rotates invites so old codes stop working", async () => {
      const viewer = await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      expect(viewer.status).toBe(200);

      const denied = await guest1.request("POST", `/api/rooms/${privateRoomId}/invite/rotate`);
      expect(denied.status).toBe(403);

      const rotated = await owner.request("POST", `/api/rooms/${privateRoomId}/invite/rotate`);
      expect(rotated.status).toBe(200);
      expect(rotated.data.inviteCode).toHaveLength(24);
      expect(rotated.data.inviteCode).not.toBe(privateInvite);

      const oldCode = await guest3.request("POST", "/api/rooms/join", {
        inviteCode: privateInvite,
      });
      expect(oldCode.status).toBe(404);

      const newCode = await guest3.request("POST", "/api/rooms/join", {
        inviteCode: rotated.data.inviteCode,
      });
      expect(newCode.status).toBe(200);
      expect(newCode.data.room.role).toBe("EDITOR");
    });
  });

  describe("role enforcement", () => {
    it("allows only the owner to update or delete the room", async () => {
      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });

      const editorRename = await guest1.request("PATCH", `/api/rooms/${privateRoomId}`, {
        name: "Editor rename",
      });
      expect(editorRename.status).toBe(403);

      const editorDelete = await guest1.request("DELETE", `/api/rooms/${privateRoomId}`);
      expect(editorDelete.status).toBe(403);

      const ownerRename = await owner.request("PATCH", `/api/rooms/${privateRoomId}`, {
        name: "Owner rename",
        visibility: "PUBLIC",
      });
      expect(ownerRename.status).toBe(200);
      expect(ownerRename.data.room.name).toBe("Owner rename");
      expect(ownerRename.data.room.visibility).toBe("PUBLIC");

      const emptyPatch = await owner.request("PATCH", `/api/rooms/${privateRoomId}`, {});
      expect(emptyPatch.status).toBe(400);

      const ownerDelete = await owner.request("DELETE", `/api/rooms/${publicRoomId}`);
      expect(ownerDelete.status).toBe(204);

      const afterDelete = await owner.request("GET", `/api/rooms/${publicRoomId}`);
      expect(afterDelete.status).toBe(404);
    });

    it("protects the owner membership from role changes and removal", async () => {
      const selfDemote = await owner.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${ownerMemberId}`,
        { role: "VIEWER" },
      );
      expect(selfDemote.status).toBe(409);
      expect(selfDemote.data.error.code).toBe("CANNOT_MODIFY_OWNER");

      const selfRemove = await owner.request(
        "DELETE",
        `/api/rooms/${privateRoomId}/members/${ownerMemberId}`,
      );
      expect(selfRemove.status).toBe(409);
      expect(selfRemove.data.error.code).toBe("CANNOT_REMOVE_OWNER");
    });

    it("forbids editors and viewers from changing roles or removing members", async () => {
      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      const detail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      const guestMembership = detail.data.room.members.find(
        (member: { userId: string }) => member.userId === guest1Id,
      );
      expect(guestMembership.role).toBe("EDITOR");

      const promoteSelf = await guest1.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${guestMembership.id}`,
        { role: "EDITOR" },
      );
      expect(promoteSelf.status).toBe(403);

      const demoteOwner = await guest1.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${ownerMemberId}`,
        { role: "VIEWER" },
      );
      expect(demoteOwner.status).toBe(403);

      const removeOwner = await guest1.request(
        "DELETE",
        `/api/rooms/${privateRoomId}/members/${ownerMemberId}`,
      );
      expect(removeOwner.status).toBe(403);
    });

    it("lets the owner demote, promote and remove members, revoking access immediately", async () => {
      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      const detail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      guest1MemberId = detail.data.room.members.find(
        (member: { userId: string }) => member.userId === guest1Id,
      ).id;

      const invalidRole = await owner.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${guest1MemberId}`,
        { role: "OWNER" },
      );
      expect(invalidRole.status).toBe(400);

      const demote = await owner.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${guest1MemberId}`,
        { role: "VIEWER" },
      );
      expect(demote.status).toBe(200);
      expect(demote.data.member.role).toBe("VIEWER");

      const viewerDetail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      expect(viewerDetail.data.room.capabilities).toEqual({
        canEdit: false,
        canRun: false,
        canReview: false,
        canManage: false,
      });

      const promote = await owner.request(
        "PATCH",
        `/api/rooms/${privateRoomId}/members/${guest1MemberId}`,
        { role: "EDITOR" },
      );
      expect(promote.data.member.role).toBe("EDITOR");

      const crossRoomMember = await owner.request(
        "PATCH",
        `/api/rooms/${publicRoomId}/members/${guest1MemberId}`,
        { role: "VIEWER" },
      );
      expect(crossRoomMember.status).toBe(404);

      const remove = await owner.request(
        "DELETE",
        `/api/rooms/${privateRoomId}/members/${guest1MemberId}`,
      );
      expect(remove.status).toBe(204);

      const afterRemoval = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      expect(afterRemoval.status).toBe(404);

      const removeAgain = await owner.request(
        "DELETE",
        `/api/rooms/${privateRoomId}/members/${guest1MemberId}`,
      );
      expect(removeAgain.status).toBe(404);
    });

    it("lets members leave but forbids the owner from leaving", async () => {
      await guest1.request("POST", `/api/rooms/${publicRoomId}/join`);

      const leave = await guest1.request("POST", `/api/rooms/${publicRoomId}/leave`);
      expect(leave.status).toBe(204);

      const afterLeave = await guest1.request("GET", `/api/rooms/${publicRoomId}`);
      expect(afterLeave.status).toBe(404);

      const ownerLeave = await owner.request("POST", `/api/rooms/${publicRoomId}/leave`);
      expect(ownerLeave.status).toBe(409);
      expect(ownerLeave.data.error.code).toBe("OWNER_CANNOT_LEAVE");
    });

    it("deletes room data in cascade when the owner deletes the room", async () => {
      await guest1.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
      const detail = await guest1.request("GET", `/api/rooms/${privateRoomId}`);
      await prisma.message.create({
        data: { roomId: privateRoomId, userId: guest1Id, body: "hello" },
      });

      const membershipsBefore = await prisma.membership.count({ where: { roomId: privateRoomId } });
      expect(membershipsBefore).toBe(2);
      expect(detail.status).toBe(200);

      const remove = await owner.request("DELETE", `/api/rooms/${privateRoomId}`);
      expect(remove.status).toBe(204);

      expect(await prisma.membership.count({ where: { roomId: privateRoomId } })).toBe(0);
      expect(await prisma.message.count({ where: { roomId: privateRoomId } })).toBe(0);
      expect(await prisma.room.count()).toBe(1);
    });
  });
});
