import { createHmac, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import { roomRoleSchema } from "./room.js";

export const COLLAB_TICKET_VERSION = 1;
export const COLLAB_TICKET_TTL_SECONDS = 120;

export const collabTicketPayloadSchema = z.object({
  v: z.literal(COLLAB_TICKET_VERSION),
  roomId: z.string().min(1).max(64),
  userId: z.string().min(1),
  name: z.string().min(1).max(120),
  image: z.string().nullable(),
  role: roomRoleSchema,
  exp: z.number().int().positive(),
});

export type CollabTicketPayload = z.infer<typeof collabTicketPayloadSchema>;

export type CollabTicketFailureReason =
  "malformed" | "bad_signature" | "invalid_payload" | "expired";

export type CollabTicketVerification =
  { ok: true; payload: CollabTicketPayload } | { ok: false; reason: CollabTicketFailureReason };

function signatureFor(payloadPart: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadPart).digest("base64url");
}

/**
 * Short-lived HMAC-signed ticket that lets a room member open a collaboration
 * connection. The API issues it only after a membership check; the Hocuspocus
 * server verifies it on connect and still re-checks the database membership.
 */
export function signCollabTicket(payload: CollabTicketPayload, secret: string): string {
  const parsed = collabTicketPayloadSchema.parse(payload);
  const payloadPart = Buffer.from(JSON.stringify(parsed)).toString("base64url");
  return `${payloadPart}.${signatureFor(payloadPart, secret)}`;
}

export function verifyCollabTicket(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): CollabTicketVerification {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { ok: false, reason: "malformed" };
  }

  const [payloadPart, providedSignature] = parts as [string, string];
  if (!payloadPart || !providedSignature) {
    return { ok: false, reason: "malformed" };
  }

  const expected = Buffer.from(signatureFor(payloadPart, secret));
  const provided = Buffer.from(providedSignature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return { ok: false, reason: "bad_signature" };
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "invalid_payload" };
  }

  const parsed = collabTicketPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    return { ok: false, reason: "invalid_payload" };
  }

  if (parsed.data.exp * 1000 <= nowMs) {
    return { ok: false, reason: "expired" };
  }

  return { ok: true, payload: parsed.data };
}
