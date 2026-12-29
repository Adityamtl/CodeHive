import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";

import { auth } from "../../auth.js";
import { env } from "../../env.js";

/**
 * Bridges Better Auth's Fetch-style handler into Fastify.
 *
 * Fastify parses JSON before the handler runs, so the parsed body is
 * serialized back into a Fetch Request. This keeps Better Auth's own
 * endpoints, cookies, OAuth callbacks and session handling intact without
 * giving up Fastify's lifecycle. Auth routes are not wrapped by our JSON
 * error handler; Better Auth owns their response contract.
 */
export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    handler: async (request, reply) => {
      const headers = fromNodeHeaders(request.headers);
      headers.delete("content-length");

      let body: string | undefined;

      if (request.method !== "GET" && request.method !== "HEAD") {
        if (typeof request.body === "string") {
          body = request.body;
        } else if (request.body !== undefined && request.body !== null) {
          if (!headers.has("content-type")) {
            headers.set("content-type", "application/json");
          }
          body = JSON.stringify(request.body);
        }
      }

      const url = new URL(request.url, env.API_ORIGIN);
      const webRequest = new Request(url, {
        method: request.method,
        headers,
        body,
      });

      const response = await auth.handler(webRequest);
      reply.status(response.status);

      const setCookies =
        typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];

      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") {
          reply.header(key, value);
        }
      });

      if (setCookies.length > 0) {
        reply.header("set-cookie", setCookies);
      }

      return reply.send(await response.text());
    },
  });
}
