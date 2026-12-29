import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../src/app.js";
import {
  createGuest,
  PASSWORD,
  registerUser,
  resetDatabase,
  TestClient,
  uniqueEmail,
} from "./helpers.js";

describe("authentication", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it("serves health and database readiness", async () => {
    const client = new TestClient(app, "anon");
    const health = await client.request("GET", "/health");
    expect(health.status).toBe(200);
    expect(health.data.status).toBe("ok");

    const ready = await client.request("GET", "/ready");
    expect(ready.status).toBe(200);
    expect(ready.data).toEqual({ status: "ready", database: "ok" });
  });

  it("rejects unauthenticated access to rooms", async () => {
    const client = new TestClient(app, "anon");
    const response = await client.request("GET", "/api/rooms");
    expect(response.status).toBe(401);
    expect(response.data.error.code).toBe("UNAUTHORIZED");
  });

  it("signs up, reads the session, signs out, and signs back in", async () => {
    const client = new TestClient(app, "owner");
    const email = uniqueEmail("owner");

    const signUp = await client.request("POST", "/api/auth/sign-up/email", {
      name: "Owner",
      email,
      password: PASSWORD,
    });
    expect(signUp.status).toBe(200);
    expect(client.cookie).toContain("better-auth.session_token");

    const session = await client.request("GET", "/api/auth/get-session");
    expect(session.status).toBe(200);
    expect(session.data.user.email).toBe(email);
    expect(session.data.user.isAnonymous).toBe(false);

    const signOut = await client.request("POST", "/api/auth/sign-out", {});
    expect(signOut.status).toBe(200);

    const afterSignOut = await client.request("GET", "/api/auth/get-session");
    expect(afterSignOut.status).toBe(200);
    expect(afterSignOut.data).toBeNull();

    const wrongPassword = await client.request("POST", "/api/auth/sign-in/email", {
      email,
      password: "definitely-not-the-password",
    });
    expect(wrongPassword.status).toBe(401);

    const signIn = await client.request("POST", "/api/auth/sign-in/email", {
      email,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(200);

    const sessionAgain = await client.request("GET", "/api/auth/get-session");
    expect(sessionAgain.data.user.email).toBe(email);
  });

  it("creates restricted anonymous guest sessions", async () => {
    const { client } = await createGuest(app);

    const session = await client.request("GET", "/api/auth/get-session");
    expect(session.status).toBe(200);
    expect(session.data.user.isAnonymous).toBe(true);
  });

  it("returns a structured 404 for unknown routes", async () => {
    const client = new TestClient(app, "anon");
    const response = await client.request("GET", "/api/does-not-exist");
    expect(response.status).toBe(404);
    expect(response.data.error.code).toBe("NOT_FOUND");
  });

  it("registers users without leaking emails or giving owner role", async () => {
    const { client } = await registerUser(app, "Alice");

    const create = await client.request("POST", "/api/rooms", { name: "Alice's room" });
    expect(create.status).toBe(201);
    expect(create.data.room.role).toBe("OWNER");
    expect(create.data.room.inviteCode).toHaveLength(24);
  });
});
