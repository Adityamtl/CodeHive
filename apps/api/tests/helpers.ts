import { prisma } from "@codehive/db";
import type { FastifyInstance } from "fastify";

export interface TestResponse<T = any> {
  status: number;
  data: T;
  body: string;
  headers: Record<string, unknown>;
}

function parseSetCookie(value: string): { name: string; pair: string; expired: boolean } | null {
  const [pair, ...attributes] = value.split(";").map((part) => part.trim());
  if (!pair) {
    return null;
  }

  const eq = pair.indexOf("=");
  if (eq <= 0) {
    return null;
  }

  const name = pair.slice(0, eq);
  const cookieValue = pair.slice(eq + 1);
  const lowerAttributes = attributes.map((attribute) => attribute.toLowerCase());
  const expired =
    cookieValue === "" ||
    lowerAttributes.some((attribute) => attribute === "max-age=0") ||
    lowerAttributes.some((attribute) => {
      if (!attribute.startsWith("expires=")) {
        return false;
      }
      return Date.parse(attribute.slice("expires=".length)) <= Date.now();
    });

  return { name, pair, expired };
}

/**
 * Minimal HTTP client over Fastify inject with a per-client cookie jar.
 * Mirrors the browser's session-cookie behavior for Better Auth.
 */
export class TestClient {
  cookie = "";

  constructor(
    private readonly app: FastifyInstance,
    readonly label: string,
  ) {}

  async request<T = any>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: unknown,
  ): Promise<TestResponse<T>> {
    const headers: Record<string, string> = { origin: "http://localhost:3000" };
    if (this.cookie) {
      headers.cookie = this.cookie;
    }

    const response = await this.app.inject({
      method,
      url,
      headers,
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

    const rawSetCookie = response.headers["set-cookie"];
    const setCookies = Array.isArray(rawSetCookie)
      ? rawSetCookie
      : typeof rawSetCookie === "string"
        ? [rawSetCookie]
        : [];

    if (setCookies.length > 0) {
      const jar = new Map(
        this.cookie
          .split("; ")
          .filter(Boolean)
          .map((entry) => [entry.slice(0, entry.indexOf("=")), entry]),
      );

      for (const raw of setCookies) {
        const parsed = parseSetCookie(raw);
        if (!parsed) continue;
        if (parsed.expired) {
          jar.delete(parsed.name);
        } else {
          jar.set(parsed.name, parsed.pair);
        }
      }

      this.cookie = [...jar.values()].join("; ");
    }

    let data: T | null = null;
    if (response.body) {
      try {
        data = JSON.parse(response.body) as T;
      } catch {
        data = response.body as unknown as T;
      }
    }

    return {
      status: response.statusCode,
      data: data as T,
      body: response.body,
      headers: response.headers,
    };
  }
}

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "User", "Verification", "Room", "RoomDocument" RESTART IDENTITY CASCADE',
  );
}

let emailCounter = 0;
export function uniqueEmail(prefix: string): string {
  emailCounter += 1;
  return `${prefix}-${Date.now()}-${emailCounter}@example.com`;
}

export const PASSWORD = "correct-horse-battery";

export async function registerUser(
  app: FastifyInstance,
  name: string,
): Promise<{ client: TestClient; email: string; userId: string }> {
  const client = new TestClient(app, name);
  const email = uniqueEmail(name.toLowerCase());

  const response = await client.request("POST", "/api/auth/sign-up/email", {
    name,
    email,
    password: PASSWORD,
  });

  if (response.status !== 200 || !response.data?.user?.id) {
    throw new Error(`Failed to register ${name}: ${response.status} ${response.body}`);
  }

  return { client, email, userId: response.data.user.id as string };
}

export async function createGuest(
  app: FastifyInstance,
): Promise<{ client: TestClient; userId: string }> {
  const client = new TestClient(app, "guest");
  const response = await client.request("POST", "/api/auth/sign-in/anonymous", {});

  if (response.status !== 200 || !response.data?.user?.id) {
    throw new Error(`Failed to create guest: ${response.status} ${response.body}`);
  }

  return { client, userId: response.data.user.id as string };
}
