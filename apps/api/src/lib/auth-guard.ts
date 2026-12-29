import { fromNodeHeaders } from "better-auth/node";
import type { FastifyReply, FastifyRequest } from "fastify";

import { auth } from "../auth.js";
import type { AuthContext } from "../types/auth.js";
import { errors } from "./errors.js";

export async function loadAuth(request: FastifyRequest): Promise<AuthContext | null> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session) {
    return null;
  }

  const user = session.user as typeof session.user & { isAnonymous?: boolean };

  return {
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
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  request.auth = await loadAuth(request);

  if (!request.auth) {
    throw errors.unauthorized();
  }
}

export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) {
    throw errors.unauthorized();
  }

  return request.auth;
}
