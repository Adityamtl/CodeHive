import { randomUUID } from "node:crypto";

import {
  COLLAB_TICKET_TTL_SECONDS,
  COLLAB_TICKET_VERSION,
  signCollabTicket,
  verifyCollabTicket,
} from "@codehive/contracts/tickets";
import { prisma } from "@codehive/db";
import type { RoomRole } from "@codehive/db";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";

import { createCollabServer } from "../src/server.js";

const TICKET_SECRET = "test-collab-ticket-secret-0123456789abcdef";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function ticketFor(
  roomId: string,
  userId: string,
  options: { role?: RoomRole; name?: string; expSeconds?: number; secret?: string } = {},
): string {
  return signCollabTicket(
    {
      v: COLLAB_TICKET_VERSION,
      roomId,
      userId,
      name: options.name ?? "Test User",
      image: null,
      role: options.role ?? "EDITOR",
      exp: Math.floor(Date.now() / 1000) + (options.expSeconds ?? COLLAB_TICKET_TTL_SECONDS),
    },
    options.secret ?? TICKET_SECRET,
  );
}

interface ConnectedClient {
  provider: HocuspocusProvider;
  doc: Y.Doc;
  scope: "read-write" | "readonly" | undefined;
}

function openClient(
  url: string,
  roomId: string,
  token: string,
): { provider: HocuspocusProvider; doc: Y.Doc; connected: Promise<ConnectedClient> } {
  const doc = new Y.Doc();
  const client: ConnectedClient = {
    provider: undefined as unknown as HocuspocusProvider,
    doc,
    scope: undefined,
  };

  let resolveConnected!: (value: ConnectedClient) => void;
  let rejectConnected!: (error: Error) => void;
  const connected = new Promise<ConnectedClient>((resolve, reject) => {
    resolveConnected = resolve;
    rejectConnected = reject;
  });

  const timer = setTimeout(
    () => rejectConnected(new Error("timed out waiting for client to sync")),
    6000,
  );

  const provider = new HocuspocusProvider({
    url,
    name: roomId,
    token,
    document: doc,
    WebSocketPolyfill: WebSocket,
    onAuthenticated: ({ scope }) => {
      client.scope = scope;
    },
    onAuthenticationFailed: ({ reason }) => {
      clearTimeout(timer);
      rejectConnected(new Error(`authentication failed: ${reason}`));
    },
    onSynced: ({ state }) => {
      if (state) {
        clearTimeout(timer);
        client.provider = provider;
        resolveConnected(client);
      }
    },
  });

  client.provider = provider;
  return { provider, doc, connected };
}

async function expectAuthFailure(url: string, roomId: string, token: string): Promise<string> {
  const doc = new Y.Doc();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for auth failure")), 6000);
    const provider = new HocuspocusProvider({
      url,
      name: roomId,
      token,
      document: doc,
      WebSocketPolyfill: WebSocket,
      onSynced: ({ state }) => {
        if (state) {
          clearTimeout(timer);
          provider.disconnect();
          reject(new Error("expected authentication failure but client synced"));
        }
      },
      onAuthenticationFailed: ({ reason }) => {
        clearTimeout(timer);
        provider.disconnect();
        doc.destroy();
        resolve(reason);
      },
    });
  });
}

describe("Hocuspocus collaboration service", () => {
  let server: ReturnType<typeof createCollabServer>;
  let wsUrl: string;
  const providers: HocuspocusProvider[] = [];
  const docs: Y.Doc[] = [];

  beforeAll(async () => {
    server = createCollabServer({
      port: 0,
      quiet: true,
      debounce: 30,
      maxDebounce: 100,
      ticketSecret: TICKET_SECRET,
    });
    await server.listen(0);
    wsUrl = `ws://127.0.0.1:${server.address.port}`;
  });

  afterAll(async () => {
    await server.destroy();
  });

  afterEach(() => {
    for (const provider of providers.splice(0)) {
      provider.disconnect();
    }
    for (const doc of docs.splice(0)) {
      doc.destroy();
    }
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "User", "Verification", "Room", "RoomDocument" RESTART IDENTITY CASCADE',
    );
  });

  async function seedRoom(options: { viewerId?: string } = {}) {
    const ownerId = `owner-${randomUUID()}`;
    const editorId = `editor-${randomUUID()}`;
    const roomId = `room-${randomUUID()}`;

    await prisma.user.createMany({
      data: [
        { id: ownerId, name: "Owner", email: `${ownerId}@example.com` },
        { id: editorId, name: "Editor", email: `${editorId}@example.com` },
      ],
    });

    await prisma.room.create({
      data: {
        id: roomId,
        name: "Collab Room",
        inviteCode: randomUUID().replace(/-/g, "").slice(0, 24),
        ownerId,
        memberships: {
          create: [
            { userId: ownerId, role: "OWNER" },
            { userId: editorId, role: "EDITOR" },
          ],
        },
      },
    });

    return { ownerId, editorId, roomId };
  }

  function track<T extends { provider: HocuspocusProvider; doc: Y.Doc }>(client: T): T {
    providers.push(client.provider);
    docs.push(client.doc);
    return client;
  }

  it("validates ticket signatures, expiry and room binding", async () => {
    const { ownerId, roomId } = await seedRoom();
    const token = ticketFor(roomId, ownerId);

    expect(verifyCollabTicket(token, TICKET_SECRET).ok).toBe(true);
    expect(verifyCollabTicket(token, "another-secret-that-is-long-enough-123456").ok).toBe(false);
    expect(
      verifyCollabTicket(ticketFor(roomId, ownerId, { expSeconds: -10 }), TICKET_SECRET),
    ).toMatchObject({ ok: false, reason: "expired" });
    expect(verifyCollabTicket("not-a-ticket", TICKET_SECRET)).toMatchObject({
      ok: false,
      reason: "malformed",
    });

    const { roomId: otherRoomId } = await seedRoom();
    expect(await expectAuthFailure(wsUrl, otherRoomId, token)).toBeTruthy();

    expect(await expectAuthFailure(wsUrl, roomId, "forged.token")).toBeTruthy();
    expect(
      await expectAuthFailure(
        wsUrl,
        roomId,
        ticketFor(roomId, ownerId, { secret: "wrong-secret-0123456789abcdefghijklmnop" }),
      ),
    ).toBeTruthy();
  });

  it("rejects tickets for users who are not members of the room", async () => {
    const { roomId } = await seedRoom();
    const outsiderId = `outsider-${randomUUID()}`;

    await prisma.user.create({
      data: { id: outsiderId, name: "Outsider", email: `${outsiderId}@example.com` },
    });

    const reason = await expectAuthFailure(wsUrl, roomId, ticketFor(roomId, outsiderId));
    expect(reason).toBe("permission-denied");

    // A ticket signed while a member still fails after the membership is revoked.
    const { editorId, roomId: secondRoomId } = await seedRoom();
    const stillValidTicket = ticketFor(secondRoomId, editorId);
    await prisma.membership.delete({
      where: { roomId_userId: { roomId: secondRoomId, userId: editorId } },
    });
    const revokedReason = await expectAuthFailure(wsUrl, secondRoomId, stillValidTicket);
    expect(revokedReason).toBe("permission-denied");
  });

  it("syncs edits between clients and persists Yjs state to PostgreSQL", async () => {
    const { ownerId, editorId, roomId } = await seedRoom();

    const owner = track(openClient(wsUrl, roomId, ticketFor(roomId, ownerId)));
    const ownerClient = await owner.connected;
    expect(ownerClient.scope).toBe("read-write");

    const editor = track(openClient(wsUrl, roomId, ticketFor(roomId, editorId)));
    const editorClient = await editor.connected;
    expect(editorClient.scope).toBe("read-write");

    const ownerText = ownerClient.doc.getText("content");
    const editorText = editorClient.doc.getText("content");

    ownerText.insert(0, "function add(a, b) {\n");

    // Poll until the remote edit reaches the second client.
    for (
      let attempt = 0;
      attempt < 50 && editorText.toString() !== ownerText.toString();
      attempt += 1
    ) {
      await sleep(40);
    }
    expect(editorText.toString()).toBe("function add(a, b) {\n");

    editorText.insert(editorText.length, "  return a + b;\n}\n");

    for (
      let attempt = 0;
      attempt < 50 && ownerText.toString() !== editorText.toString();
      attempt += 1
    ) {
      await sleep(40);
    }
    expect(ownerText.toString()).toBe("function add(a, b) {\n  return a + b;\n}\n");

    // Persistence is debounced; wait for the row and verify it is a valid Yjs update.
    let stored: { state: Uint8Array } | null = null;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      stored = await prisma.roomDocument.findUnique({
        where: { roomId },
        select: { state: true },
      });
      if (stored && stored.state.byteLength > 2) {
        break;
      }
      await sleep(50);
    }

    expect(stored).not.toBeNull();

    const restored = new Y.Doc();
    docs.push(restored);
    Y.applyUpdate(restored, new Uint8Array(stored!.state));
    expect(restored.getText("content").toString()).toBe(
      "function add(a, b) {\n  return a + b;\n}\n",
    );
  });

  it("loads the persisted document for a later connection", async () => {
    const { ownerId, roomId } = await seedRoom();

    const first = track(openClient(wsUrl, roomId, ticketFor(roomId, ownerId)));
    const firstClient = await first.connected;
    firstClient.doc.getText("content").insert(0, "persisted across sessions");

    let stored = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const row = await prisma.roomDocument.findUnique({ where: { roomId } });
      if (row && row.state.byteLength > 0) {
        stored = true;
        break;
      }
      await sleep(50);
    }
    expect(stored).toBe(true);

    first.provider.disconnect();
    await sleep(100);

    const second = track(openClient(wsUrl, roomId, ticketFor(roomId, ownerId)));
    const secondClient = await second.connected;
    expect(secondClient.doc.getText("content").toString()).toBe("persisted across sessions");
  });

  it("gives VIEWER memberships read-only sync while editors keep writing", async () => {
    const { ownerId, roomId, editorId } = await seedRoom();
    await prisma.membership.update({
      where: { roomId_userId: { roomId, userId: editorId } },
      data: { role: "VIEWER" },
    });

    const owner = track(openClient(wsUrl, roomId, ticketFor(roomId, ownerId)));
    const ownerClient = await owner.connected;
    const ownerText = ownerClient.doc.getText("content");
    ownerText.insert(0, "owner text");

    for (let attempt = 0; attempt < 50 && ownerText.toString() !== "owner text"; attempt += 1) {
      await sleep(20);
    }

    // Ticket carries EDITOR, but the database role (VIEWER) is authoritative.
    const viewer = track(
      openClient(wsUrl, roomId, ticketFor(roomId, editorId, { role: "EDITOR" })),
    );
    const viewerClient = await viewer.connected;
    expect(viewerClient.scope).toBe("readonly");

    const viewerText = viewerClient.doc.getText("content");
    for (let attempt = 0; attempt < 50 && viewerText.toString() !== "owner text"; attempt += 1) {
      await sleep(40);
    }
    expect(viewerText.toString()).toBe("owner text");

    viewerText.insert(viewerText.length, " + hacked");
    await sleep(300);

    expect(ownerText.toString()).toBe("owner text");

    ownerText.insert(ownerText.length, " + more");
    for (let attempt = 0; attempt < 50 && !viewerText.toString().includes("+ more"); attempt += 1) {
      await sleep(40);
    }

    // Server state never contains the viewer's rejected edit; the viewer's
    // local doc may hold an unconfirmed local change (a real UI disables
    // editing), but the canonical document remains the owner's text.
    expect(ownerText.toString()).toBe("owner text + more");
    expect(viewerText.toString()).toContain("+ more");
  });
});
