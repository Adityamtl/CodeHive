import { createHash } from "node:crypto";

/**
 * Stable fingerprint for a piece of code in a given language. Used as the
 * cache key for AI reviews so identical submissions in a room reuse a
 * completed review instead of paying for another model call.
 */
export function hashCode(language: string, code: string): string {
  return createHash("sha256").update(language).update("\0").update(code).digest("hex");
}
