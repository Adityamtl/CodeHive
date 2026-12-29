import { hashCode } from "@codehive/contracts/hash";
import { verifyCollabTicket } from "@codehive/contracts/tickets";
import { prisma } from "@codehive/db";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";
import { env } from "../src/env.js";
import { getExecutionQueue, getReviewQueue } from "../src/lib/queues.js";
import { createGuest, registerUser, resetDatabase, TestClient } from "./helpers.js";

async function clearQueues(): Promise<void> {
  await Promise.all([
    getExecutionQueue().obliterate({ force: true }),
    getReviewQueue().obliterate({ force: true }),
  ]);
}

describe("collaboration tickets, executions, and AI reviews", () => {
  let app: FastifyInstance;
  let anon: TestClient;
  let owner: TestClient;
  let ownerId: string;
  let editor: TestClient;
  let editorId: string;
  let viewer: TestClient;
  let viewerId: string;
  let outsider: TestClient;
  let roomId: string;
  let roomInvite: string;
  let viewerMemberId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
  });

  afterAll(async () => {
    await clearQueues();
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase();
    await clearQueues();

    anon = new TestClient(app, "anon");

    const ownerAccount = await registerUser(app, "Owner");
    owner = ownerAccount.client;
    ownerId = ownerAccount.userId;

    const editorAccount = await createGuest(app);
    editor = editorAccount.client;
    editorId = editorAccount.userId;

    const viewerAccount = await createGuest(app);
    viewer = viewerAccount.client;
    viewerId = viewerAccount.userId;

    outsider = (await createGuest(app)).client;

    const created = await owner.request("POST", "/api/rooms", {
      name: "Workflow Room",
      language: "javascript",
    });
    expect(created.status).toBe(201);
    roomId = created.data.room.id;
    roomInvite = created.data.room.inviteCode;

    expect(
      (await editor.request("POST", "/api/rooms/join", { inviteCode: roomInvite })).status,
    ).toBe(200);
    expect(
      (await viewer.request("POST", "/api/rooms/join", { inviteCode: roomInvite })).status,
    ).toBe(200);

    const detail = await owner.request("GET", `/api/rooms/${roomId}`);
    viewerMemberId = detail.data.room.members.find(
      (member: { userId: string }) => member.userId === viewerId,
    ).id;

    const demote = await owner.request("PATCH", `/api/rooms/${roomId}/members/${viewerMemberId}`, {
      role: "VIEWER",
    });
    expect(demote.status).toBe(200);
    expect(demote.data.member.role).toBe("VIEWER");
  });

  describe("POST /api/rooms/:roomId/collab-ticket", () => {
    it("issues a short-lived ticket bound to the member and room", async () => {
      const response = await owner.request("POST", `/api/rooms/${roomId}/collab-ticket`);

      expect(response.status).toBe(200);
      expect(response.data.documentName).toBe(roomId);
      expect(typeof response.data.ticket).toBe("string");

      const verification = verifyCollabTicket(response.data.ticket, env.COLLAB_TICKET_SECRET);
      expect(verification.ok).toBe(true);
      if (verification.ok) {
        expect(verification.payload).toMatchObject({
          v: 1,
          roomId,
          userId: ownerId,
          name: "Owner",
          role: "OWNER",
        });
        expect(verification.payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
        expect(verification.payload.exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 120);
      }

      const expiresInMs = Date.parse(response.data.expiresAt) - Date.now();
      expect(expiresInMs).toBeGreaterThan(100_000);
      expect(expiresInMs).toBeLessThanOrEqual(121_000);
    });

    it("reflects each member's own server-side role in the ticket", async () => {
      const editorTicket = await editor.request("POST", `/api/rooms/${roomId}/collab-ticket`);
      expect(editorTicket.status).toBe(200);
      const verifiedEditor = verifyCollabTicket(editorTicket.data.ticket, env.COLLAB_TICKET_SECRET);
      expect(verifiedEditor).toMatchObject({
        ok: true,
        payload: { userId: editorId, role: "EDITOR" },
      });

      const viewerTicket = await viewer.request("POST", `/api/rooms/${roomId}/collab-ticket`);
      expect(viewerTicket.status).toBe(200);
      const verifiedViewer = verifyCollabTicket(viewerTicket.data.ticket, env.COLLAB_TICKET_SECRET);
      expect(verifiedViewer).toMatchObject({
        ok: true,
        payload: { userId: viewerId, role: "VIEWER" },
      });
    });

    it("returns 401 to anonymous callers and 404 to non-members and missing rooms", async () => {
      const unauthenticated = await anon.request("POST", `/api/rooms/${roomId}/collab-ticket`);
      expect(unauthenticated.status).toBe(401);

      const nonMember = await outsider.request("POST", `/api/rooms/${roomId}/collab-ticket`);
      expect(nonMember.status).toBe(404);
      expect(nonMember.data.error.code).toBe("NOT_FOUND");

      const missing = await owner.request("POST", "/api/rooms/no-such-room/collab-ticket");
      expect(missing.status).toBe(404);
    });
  });

  describe("executions", () => {
    it("lets an editor queue code and enqueues exactly one BullMQ job", async () => {
      const response = await editor.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "console.log(6 * 7);",
        stdin: "",
      });

      expect(response.status).toBe(202);
      expect(response.data.execution).toMatchObject({
        roomId,
        userId: editorId,
        language: "javascript",
        code: "console.log(6 * 7);",
        stdin: "",
        status: "QUEUED",
        stdout: null,
        stderr: null,
        exitCode: null,
      });

      const job = await getExecutionQueue().getJob(response.data.execution.id);
      expect(job).not.toBeNull();
      expect(job?.data).toEqual({ executionId: response.data.execution.id });

      const stored = await prisma.execution.findUnique({
        where: { id: response.data.execution.id },
      });
      expect(stored?.status).toBe("QUEUED");
    });

    it("stores completed worker output and exposes it to every room member", async () => {
      const queued = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "console.log(42);",
      });
      const executionId = queued.data.execution.id;

      await prisma.execution.update({
        where: { id: executionId },
        data: {
          status: "COMPLETED",
          stdout: "42\n",
          stderr: "",
          compileOutput: null,
          exitCode: 0,
          durationMs: 12,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });

      const detail = await viewer.request("GET", `/api/rooms/${roomId}/executions/${executionId}`);
      expect(detail.status).toBe(200);
      expect(detail.data.execution).toMatchObject({
        id: executionId,
        status: "COMPLETED",
        stdout: "42\n",
        exitCode: 0,
        durationMs: 12,
      });
    });

    it("rejects viewers, non-members and malformed payloads", async () => {
      const payload = { language: "javascript", code: "console.log(1);" };

      const viewerRun = await viewer.request("POST", `/api/rooms/${roomId}/executions`, payload);
      expect(viewerRun.status).toBe(403);
      expect(viewerRun.data.error.code).toBe("FORBIDDEN");

      const outsiderRun = await outsider.request(
        "POST",
        `/api/rooms/${roomId}/executions`,
        payload,
      );
      expect(outsiderRun.status).toBe(404);

      const unauthenticated = await anon.request(
        "POST",
        `/api/rooms/${roomId}/executions`,
        payload,
      );
      expect(unauthenticated.status).toBe(401);

      const emptyCode = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "",
      });
      expect(emptyCode.status).toBe(400);
      expect(emptyCode.data.error.code).toBe("VALIDATION_ERROR");

      const badLanguage = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "cobol",
        code: "DISPLAY 'HI'.",
      });
      expect(badLanguage.status).toBe(400);

      const hugeStdin = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "1;",
        stdin: "x".repeat(10_001),
      });
      expect(hugeStdin.status).toBe(400);

      expect(await prisma.execution.count()).toBe(0);
      expect(await getExecutionQueue().getWaitingCount()).toBe(0);
    });

    it("lists only room executions and hides executions from other rooms", async () => {
      const first = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "console.log('first');",
      });
      const second = await owner.request("POST", `/api/rooms/${roomId}/executions`, {
        language: "javascript",
        code: "console.log('second');",
      });

      const otherRoom = await owner.request("POST", "/api/rooms", { name: "Other Room" });
      const otherRoomId = otherRoom.data.room.id;
      const otherExecution = await owner.request("POST", `/api/rooms/${otherRoomId}/executions`, {
        language: "javascript",
        code: "console.log('other');",
      });

      const list = await editor.request("GET", `/api/rooms/${roomId}/executions`);
      expect(list.status).toBe(200);
      expect(list.data.executions.map((item: { id: string }) => item.id)).toEqual([
        second.data.execution.id,
        first.data.execution.id,
      ]);

      const crossRoom = await owner.request(
        "GET",
        `/api/rooms/${roomId}/executions/${otherExecution.data.execution.id}`,
      );
      expect(crossRoom.status).toBe(404);

      const outsiderList = await outsider.request("GET", `/api/rooms/${roomId}/executions`);
      expect(outsiderList.status).toBe(404);
      const outsiderDetail = await outsider.request(
        "GET",
        `/api/rooms/${roomId}/executions/${first.data.execution.id}`,
      );
      expect(outsiderDetail.status).toBe(404);
    });
  });

  describe("reviews", () => {
    const code = "function add(a, b) {\n  return a + b;\n}\n";

    it("enqueues an AI review for editors and exposes it read-only to viewers", async () => {
      const response = await editor.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });

      expect(response.status).toBe(202);
      expect(response.data.cached).toBe(false);
      expect(response.data.review).toMatchObject({
        roomId,
        userId: editorId,
        language: "javascript",
        code,
        codeHash: hashCode("javascript", code),
        status: "QUEUED",
        summary: null,
        findings: null,
      });

      const job = await getReviewQueue().getJob(response.data.review.id);
      expect(job?.data).toEqual({ reviewId: response.data.review.id });

      const viewerRead = await viewer.request(
        "GET",
        `/api/rooms/${roomId}/reviews/${response.data.review.id}`,
      );
      expect(viewerRead.status).toBe(200);
      expect(viewerRead.data.review.id).toBe(response.data.review.id);
    });

    it("forbids viewers from requesting reviews and hides reviews from non-members", async () => {
      const viewerRequest = await viewer.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });
      expect(viewerRequest.status).toBe(403);
      expect(viewerRequest.data.error.code).toBe("FORBIDDEN");

      const outsiderRequest = await outsider.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });
      expect(outsiderRequest.status).toBe(404);

      const created = await owner.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });
      const reviewId = created.data.review.id;

      const outsiderRead = await outsider.request(
        "GET",
        `/api/rooms/${roomId}/reviews/${reviewId}`,
      );
      expect(outsiderRead.status).toBe(404);
      const outsiderList = await outsider.request("GET", `/api/rooms/${roomId}/reviews`);
      expect(outsiderList.status).toBe(404);

      const blank = await owner.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code: "  ",
      });
      expect(blank.status).toBe(400);
    });

    it("serves completed reviews from the per-room cache for identical code", async () => {
      const first = await owner.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });
      const reviewId = first.data.review.id;

      const findings = [
        {
          severity: "warning",
          title: "No input validation",
          detail: "add() assumes both arguments are numbers.",
          line: 2,
          suggestion: "Validate or coerce inputs.",
        },
        {
          severity: "info",
          title: "Missing tests",
          detail: "Add unit tests for negative numbers and zero.",
          line: null,
          suggestion: null,
        },
      ];

      await prisma.review.update({
        where: { id: reviewId },
        data: {
          status: "COMPLETED",
          summary: "Small helper; mostly fine.",
          findings,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      });

      const cached = await editor.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code,
      });
      expect(cached.status).toBe(200);
      expect(cached.data.cached).toBe(true);
      expect(cached.data.review.id).toBe(reviewId);
      expect(cached.data.review.status).toBe("COMPLETED");
      expect(cached.data.review.summary).toBe("Small helper; mostly fine.");
      expect(cached.data.review.findings).toEqual(findings);

      expect(
        await prisma.review.count({ where: { roomId, codeHash: hashCode("javascript", code) } }),
      ).toBe(1);

      const changed = await editor.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "javascript",
        code: `${code}// changed\n`,
      });
      expect(changed.status).toBe(202);
      expect(changed.data.cached).toBe(false);
      expect(changed.data.review.id).not.toBe(reviewId);

      const otherLanguage = await editor.request("POST", `/api/rooms/${roomId}/reviews`, {
        language: "typescript",
        code,
      });
      expect(otherLanguage.status).toBe(202);
      expect(otherLanguage.data.cached).toBe(false);

      const detail = await owner.request("GET", `/api/rooms/${roomId}/reviews/${reviewId}`);
      expect(detail.status).toBe(200);
      expect(detail.data.review.findings).toHaveLength(2);

      const list = await owner.request("GET", `/api/rooms/${roomId}/reviews`);
      expect(list.status).toBe(200);
      expect(list.data.reviews).toHaveLength(3);

      // Identical code in a different room is not served from this room's cache.
      const secondRoom = await owner.request("POST", "/api/rooms", { name: "Second Room" });
      const otherRoomReview = await owner.request(
        "POST",
        `/api/rooms/${secondRoom.data.room.id}/reviews`,
        { language: "javascript", code },
      );
      expect(otherRoomReview.status).toBe(202);
      expect(otherRoomReview.data.cached).toBe(false);
      expect(otherRoomReview.data.review.id).not.toBe(reviewId);
    });
  });
});
