import { prisma } from "@codehive/db";
import type { FastifyInstance } from "fastify";
import type { AddressInfo } from "node:net";
import { io as createSocket, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";
import { attachRealtime } from "../src/realtime/socket.js";
import { createGuest, registerUser, resetDatabase, TestClient } from "./helpers.js";

const openSockets: Socket[] = [];

function connectSocket(url: string, cookie?: string): Socket {
  const socket = createSocket(url, {
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    ...(cookie ? { extraHeaders: { cookie } } : {}),
  });
  openSockets.push(socket);
  return socket;
}

function waitForConnect(socket: Socket, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.connected) {
      resolve();
      return;
    }

    const timer = setTimeout(() => reject(new Error("socket connect timeout")), timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (error: Error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function expectConnectError(socket: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("expected connect_error, got none")), 4000);
    socket.once("connect", () => {
      clearTimeout(timer);
      reject(new Error("expected connect_error, socket connected instead"));
    });
    socket.once("connect_error", (error: Error) => {
      clearTimeout(timer);
      resolve(error.message);
    });
  });
}

function waitForEvent<T = any>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function emitWithAck<T = any>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs = 4000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ack timeout for ${event}`)), timeoutMs);
    socket.emit(event, payload, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("realtime authorization and chat", () => {
  let app: FastifyInstance;
  let url: string;
  let owner: { client: TestClient; userId: string };
  let guest: { client: TestClient; userId: string };
  let guest2: { client: TestClient; userId: string };
  let privateRoomId: string;
  let privateInvite: string;
  let ownerMemberId: string;
  let guestMemberId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    attachRealtime(app);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address() as AddressInfo;
    url = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    for (const socket of openSockets.splice(0)) {
      socket.disconnect();
    }
  });

  beforeEach(async () => {
    await resetDatabase();

    owner = await registerUser(app, "Owner");
    guest = await createGuest(app);
    guest2 = await createGuest(app);

    const created = await owner.client.request("POST", "/api/rooms", { name: "Realtime Room" });
    privateRoomId = created.data.room.id;
    privateInvite = created.data.room.inviteCode;

    const detail = await owner.client.request("GET", `/api/rooms/${privateRoomId}`);
    ownerMemberId = detail.data.room.members.find(
      (member: { role: string }) => member.role === "OWNER",
    ).id;

    await guest.client.request("POST", "/api/rooms/join", { inviteCode: privateInvite });
    const guestDetail = await guest.client.request("GET", `/api/rooms/${privateRoomId}`);
    guestMemberId = guestDetail.data.room.members.find(
      (member: { userId: string }) => member.userId === guest.userId,
    ).id;
  });

  it("rejects sockets without a valid session", async () => {
    const missingCookie = connectSocket(url);
    expect(await expectConnectError(missingCookie)).toBe("UNAUTHORIZED");

    const invalidCookie = connectSocket(url, "better-auth.session_token=forged-token");
    expect(await expectConnectError(invalidCookie)).toBe("UNAUTHORIZED");
  });

  it("rejects room:join for non-members and malformed payloads", async () => {
    const guest2Socket = connectSocket(url, guest2.client.cookie);
    await waitForConnect(guest2Socket);

    const notFoundEvent = waitForEvent<{ code: string }>(guest2Socket, "room:error");
    const denied = await emitWithAck(guest2Socket, "room:join", { roomId: privateRoomId });
    expect(denied).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect((await notFoundEvent).code).toBe("NOT_FOUND");

    const invalid = await emitWithAck(guest2Socket, "room:join", { roomId: "" });
    expect(invalid).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });

    const malformed = await emitWithAck(guest2Socket, "room:join", null);
    expect(malformed).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });

  it("joins members, tracks presence, and broadcasts chat messages", async () => {
    const ownerSocket = connectSocket(url, owner.client.cookie);
    await waitForConnect(ownerSocket);

    const ownerJoined = waitForEvent<any>(ownerSocket, "room:joined");
    const ownerJoinAck = await emitWithAck(ownerSocket, "room:join", { roomId: privateRoomId });
    expect(ownerJoinAck.ok).toBe(true);
    expect(ownerJoinAck.users).toHaveLength(1);
    expect((await ownerJoined).roomId).toBe(privateRoomId);

    const guestSocket = connectSocket(url, guest.client.cookie);
    await waitForConnect(guestSocket);

    const ownerSeesPresence = waitForEvent<any>(ownerSocket, "presence:update");
    const guestJoined = waitForEvent<any>(guestSocket, "room:joined");
    const guestJoinAck = await emitWithAck(guestSocket, "room:join", { roomId: privateRoomId });
    expect(guestJoinAck.ok).toBe(true);
    expect(guestJoinAck.users).toHaveLength(2);

    const guestRoomJoined = await guestJoined;
    expect(guestRoomJoined.roomId).toBe(privateRoomId);

    const presence = await ownerSeesPresence;
    expect(presence.roomId).toBe(privateRoomId);
    expect(presence.users.map((user: { userId: string }) => user.userId).sort()).toEqual(
      [owner.userId, guest.userId].sort(),
    );

    const ownerReceivesMessage = waitForEvent<any>(ownerSocket, "message:created");
    const guestReceivesMessage = waitForEvent<any>(guestSocket, "message:created");
    const sendAck = await emitWithAck(guestSocket, "message:send", {
      roomId: privateRoomId,
      body: "  Hello from the guest  ",
    });

    expect(sendAck.ok).toBe(true);
    expect(sendAck.message.body).toBe("Hello from the guest");
    expect(sendAck.message.author.id).toBe(guest.userId);

    const ownerMessage = await ownerReceivesMessage;
    const guestMessage = await guestReceivesMessage;
    expect(ownerMessage.id).toBe(sendAck.message.id);
    expect(guestMessage.id).toBe(sendAck.message.id);

    const stored = await prisma.message.findMany({ where: { roomId: privateRoomId } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.body).toBe("Hello from the guest");

    const emptyAck = await emitWithAck(guestSocket, "message:send", {
      roomId: privateRoomId,
      body: "   ",
    });
    expect(emptyAck).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });

    const longAck = await emitWithAck(guestSocket, "message:send", {
      roomId: privateRoomId,
      body: "x".repeat(2001),
    });
    expect(longAck).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });

  it("denies messages from non-members and revoked members; viewers may still chat", async () => {
    const ownerSocket = connectSocket(url, owner.client.cookie);
    const guestSocket = connectSocket(url, guest.client.cookie);
    const guest2Socket = connectSocket(url, guest2.client.cookie);
    await Promise.all([
      waitForConnect(ownerSocket),
      waitForConnect(guestSocket),
      waitForConnect(guest2Socket),
    ]);

    await emitWithAck(ownerSocket, "room:join", { roomId: privateRoomId });
    await emitWithAck(guestSocket, "room:join", { roomId: privateRoomId });

    // A non-member cannot post, even without joining the socket room.
    const outsiderAck = await emitWithAck(guest2Socket, "message:send", {
      roomId: privateRoomId,
      body: "sneaky",
    });
    expect(outsiderAck).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    const ownerMessageEvents: unknown[] = [];
    ownerSocket.on("message:created", (message) => ownerMessageEvents.push(message));

    // Demoted viewers keep their membership, so chat still works.
    const demote = await owner.client.request(
      "PATCH",
      `/api/rooms/${privateRoomId}/members/${guestMemberId}`,
      { role: "VIEWER" },
    );
    expect(demote.status).toBe(200);

    const viewerAck = await emitWithAck(guestSocket, "message:send", {
      roomId: privateRoomId,
      body: "viewer can still chat",
    });
    expect(viewerAck.ok).toBe(true);

    await sleep(50);
    expect(ownerMessageEvents).toHaveLength(1);

    // Removing the membership revokes posting immediately, without rejoining.
    const remove = await owner.client.request(
      "DELETE",
      `/api/rooms/${privateRoomId}/members/${guestMemberId}`,
    );
    expect(remove.status).toBe(204);

    const revokedAck = await emitWithAck(guestSocket, "message:send", {
      roomId: privateRoomId,
      body: "after removal",
    });
    expect(revokedAck).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    await sleep(50);
    expect(ownerMessageEvents).toHaveLength(1);
    expect(await prisma.message.count({ where: { roomId: privateRoomId } })).toBe(1);

    const memberCount = await prisma.membership.count({ where: { roomId: privateRoomId } });
    expect(memberCount).toBe(1);
    expect(ownerMemberId).toBeTruthy();
  });

  it("serves persisted chat history to members only, oldest first", async () => {
    const ownerSocket = connectSocket(url, owner.client.cookie);
    await waitForConnect(ownerSocket);
    await emitWithAck(ownerSocket, "room:join", { roomId: privateRoomId });

    const first = await emitWithAck(ownerSocket, "message:send", {
      roomId: privateRoomId,
      body: "first message",
    });
    expect(first.ok).toBe(true);
    const second = await emitWithAck(ownerSocket, "message:send", {
      roomId: privateRoomId,
      body: "second message",
    });
    expect(second.ok).toBe(true);

    // Non-members and missing rooms both look like 404.
    const outsider = await guest2.client.request("GET", `/api/rooms/${privateRoomId}/messages`);
    expect(outsider.status).toBe(404);
    expect(outsider.data.error.code).toBe("NOT_FOUND");

    const missing = await owner.client.request("GET", "/api/rooms/missing-room/messages");
    expect(missing.status).toBe(404);

    const history = await guest.client.request("GET", `/api/rooms/${privateRoomId}/messages`);
    expect(history.status).toBe(200);
    expect(history.data.messages).toHaveLength(2);
    expect(history.data.messages.map((message: { body: string }) => message.body)).toEqual([
      "first message",
      "second message",
    ]);
    expect(history.data.messages[0]).toMatchObject({
      roomId: privateRoomId,
      author: { id: owner.userId, name: "Owner" },
    });

    // History is capped at the 50 most recent messages, returned oldest first.
    const base = Date.now() - 120_000;
    await prisma.message.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        roomId: privateRoomId,
        userId: owner.userId,
        body: `bulk ${index}`,
        createdAt: new Date(base + index * 1000),
      })),
    });

    const capped = await owner.client.request("GET", `/api/rooms/${privateRoomId}/messages`);
    expect(capped.status).toBe(200);
    expect(capped.data.messages).toHaveLength(50);
    expect(capped.data.messages[0].body).toBe("bulk 7");
    expect(capped.data.messages[47].body).toBe("bulk 54");
    expect(capped.data.messages[48].body).toBe("first message");
    expect(capped.data.messages[49].body).toBe("second message");
  });

  it("updates presence on leave and disconnect, and rate-limits message floods", async () => {
    const ownerSocket = connectSocket(url, owner.client.cookie);
    const guestSocket = connectSocket(url, guest.client.cookie);
    await Promise.all([waitForConnect(ownerSocket), waitForConnect(guestSocket)]);

    await emitWithAck(ownerSocket, "room:join", { roomId: privateRoomId });

    const initialPresence = waitForEvent<any>(ownerSocket, "presence:update");
    const firstJoin = await emitWithAck(guestSocket, "room:join", { roomId: privateRoomId });
    expect(firstJoin.ok).toBe(true);
    expect((await initialPresence).users).toHaveLength(2);

    const leavePresence = waitForEvent<any>(ownerSocket, "presence:update");
    const leaveAck = await emitWithAck(guestSocket, "room:leave", { roomId: privateRoomId });
    expect(leaveAck).toEqual({ ok: true });
    expect((await leavePresence).users.map((user: { userId: string }) => user.userId)).toEqual([
      owner.userId,
    ]);

    const rejoinPresence = waitForEvent<any>(ownerSocket, "presence:update");
    const joinAgain = await emitWithAck(guestSocket, "room:join", { roomId: privateRoomId });
    expect(joinAgain.ok).toBe(true);
    expect((await rejoinPresence).users).toHaveLength(2);

    const disconnectPresence = waitForEvent<any>(ownerSocket, "presence:update");
    guestSocket.disconnect();
    const afterDisconnect = await disconnectPresence;
    expect(afterDisconnect.users).toHaveLength(1);
    expect(afterDisconnect.users[0].userId).toBe(owner.userId);

    const ackResults: any[] = [];
    for (let attempt = 0; attempt < 9; attempt += 1) {
      ackResults.push(
        await emitWithAck(ownerSocket, "message:send", {
          roomId: privateRoomId,
          body: `flood ${attempt}`,
        }),
      );
    }

    expect(ackResults.slice(0, 8).every((ack) => ack.ok === true)).toBe(true);
    expect(ackResults[8]).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });
});
