function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

// NEXT_PUBLIC_* values must be referenced literally so Next.js can inline them
// into the client bundle at build time.
export const API_URL = trimTrailingSlash(
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
);

export const SOCKET_URL = trimTrailingSlash(
  process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000",
);

export const COLLAB_URL = process.env.NEXT_PUBLIC_COLLAB_URL ?? "ws://localhost:4001/collab";

export const GITHUB_AUTH_ENABLED = process.env.NEXT_PUBLIC_GITHUB_AUTH_ENABLED === "true";
