import type {
  AssignableRoomRole,
  ChatMessage,
  CreateExecutionInput,
  CreateReviewInput,
  CreateRoomInput,
  ExecutionDto,
  LanguageId,
  ReviewDto,
  RoomVisibility,
  UpdateRoomInput,
} from "@codehive/contracts";

import { API_URL } from "./env";
import type { AuthUser, CollabTicket, RoomDetail, RoomMember, RoomSummary } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface ApiRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

function errorMessage(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;

    if (record.error && typeof record.error === "object") {
      const error = record.error as Record<string, unknown>;
      return {
        message: typeof error.message === "string" ? error.message : fallback,
        code: typeof error.code === "string" ? error.code : "REQUEST_FAILED",
      };
    }

    if (typeof record.message === "string" && record.message.trim().length > 0) {
      return {
        message: record.message,
        code: typeof record.code === "string" ? record.code : "REQUEST_FAILED",
      };
    }
  }

  return { message: fallback, code: "REQUEST_FAILED" };
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      cache: "no-store",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Could not reach the CodeHive server. Check your connection and try again.",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let payload: unknown = null;

  if (text.length > 0) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const fallback =
      response.status >= 500
        ? "The server ran into a problem. Please try again."
        : "The request could not be completed.";
    const { message, code } = errorMessage(payload, fallback);
    const details =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { details?: unknown } }).error?.details
        : undefined;

    throw new ApiError(response.status, code, message, details);
  }

  return payload as T;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message;
  }

  return "Something went wrong. Please try again.";
}

export const authApi = {
  async me(): Promise<AuthUser | null> {
    const data = await apiFetch<{ user?: AuthUser } | null>("/api/auth/get-session");
    return data?.user ?? null;
  },

  async signInEmail(email: string, password: string): Promise<void> {
    await apiFetch("/api/auth/sign-in/email", {
      method: "POST",
      body: { email, password },
    });
  },

  async signUpEmail(name: string, email: string, password: string): Promise<void> {
    await apiFetch("/api/auth/sign-up/email", {
      method: "POST",
      body: { name, email, password },
    });
  },

  async signInAnonymous(): Promise<void> {
    await apiFetch("/api/auth/sign-in/anonymous", { method: "POST", body: {} });
  },

  async signOut(): Promise<void> {
    await apiFetch("/api/auth/sign-out", { method: "POST", body: {} });
  },

  async startGithubSignIn(callbackURL: string): Promise<string> {
    const data = await apiFetch<{ url?: string }>("/api/auth/sign-in/social", {
      method: "POST",
      body: {
        provider: "github",
        callbackURL,
        errorCallbackURL: `${window.location.origin}/login?error=oauth`,
        disableRedirect: true,
      },
    });

    if (!data.url) {
      throw new ApiError(500, "OAUTH_START_FAILED", "GitHub sign-in could not be started.");
    }

    return data.url;
  },
};

export const roomsApi = {
  async list(): Promise<RoomSummary[]> {
    const data = await apiFetch<{ rooms: RoomSummary[] }>("/api/rooms");
    return data.rooms;
  },

  async create(input: CreateRoomInput): Promise<RoomDetail> {
    const data = await apiFetch<{ room: RoomDetail }>("/api/rooms", {
      method: "POST",
      body: input,
    });
    return data.room;
  },

  async get(roomId: string): Promise<RoomDetail> {
    const data = await apiFetch<{ room: RoomDetail }>(`/api/rooms/${encodeURIComponent(roomId)}`);
    return data.room;
  },

  async update(roomId: string, input: UpdateRoomInput): Promise<RoomDetail> {
    const data = await apiFetch<{ room: RoomDetail }>(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: "PATCH",
      body: input,
    });
    return data.room;
  },

  async remove(roomId: string): Promise<void> {
    await apiFetch<void>(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: "DELETE",
    });
  },

  async joinByInvite(inviteCode: string): Promise<RoomSummary> {
    const data = await apiFetch<{ room: RoomSummary }>("/api/rooms/join", {
      method: "POST",
      body: { inviteCode },
    });
    return data.room;
  },

  async joinPublic(roomId: string): Promise<RoomSummary> {
    const data = await apiFetch<{ room: RoomSummary }>(
      `/api/rooms/${encodeURIComponent(roomId)}/join`,
      { method: "POST", body: {} },
    );
    return data.room;
  },

  async leave(roomId: string): Promise<void> {
    await apiFetch<void>(`/api/rooms/${encodeURIComponent(roomId)}/leave`, {
      method: "POST",
      body: {},
    });
  },

  async rotateInvite(roomId: string): Promise<string> {
    const data = await apiFetch<{ inviteCode: string }>(
      `/api/rooms/${encodeURIComponent(roomId)}/invite/rotate`,
      { method: "POST", body: {} },
    );
    return data.inviteCode;
  },

  async updateMemberRole(
    roomId: string,
    memberId: string,
    role: AssignableRoomRole,
  ): Promise<RoomMember> {
    const data = await apiFetch<{ member: RoomMember }>(
      `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      { method: "PATCH", body: { role } },
    );
    return data.member;
  },

  async removeMember(roomId: string, memberId: string): Promise<void> {
    await apiFetch<void>(
      `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      { method: "DELETE" },
    );
  },

  async createCollabTicket(roomId: string): Promise<CollabTicket> {
    return apiFetch<CollabTicket>(`/api/rooms/${encodeURIComponent(roomId)}/collab-ticket`, {
      method: "POST",
      body: {},
    });
  },

  async listMessages(roomId: string): Promise<ChatMessage[]> {
    const data = await apiFetch<{ messages: ChatMessage[] }>(
      `/api/rooms/${encodeURIComponent(roomId)}/messages`,
    );
    return data.messages;
  },
};

export const executionsApi = {
  async list(roomId: string): Promise<ExecutionDto[]> {
    const data = await apiFetch<{ executions: ExecutionDto[] }>(
      `/api/rooms/${encodeURIComponent(roomId)}/executions`,
    );
    return data.executions;
  },

  async create(roomId: string, input: CreateExecutionInput): Promise<ExecutionDto> {
    const data = await apiFetch<{ execution: ExecutionDto }>(
      `/api/rooms/${encodeURIComponent(roomId)}/executions`,
      { method: "POST", body: input },
    );
    return data.execution;
  },

  async get(roomId: string, executionId: string): Promise<ExecutionDto> {
    const data = await apiFetch<{ execution: ExecutionDto }>(
      `/api/rooms/${encodeURIComponent(roomId)}/executions/${encodeURIComponent(executionId)}`,
    );
    return data.execution;
  },
};

export const reviewsApi = {
  async list(roomId: string): Promise<ReviewDto[]> {
    const data = await apiFetch<{ reviews: ReviewDto[] }>(
      `/api/rooms/${encodeURIComponent(roomId)}/reviews`,
    );
    return data.reviews;
  },

  async create(
    roomId: string,
    input: CreateReviewInput,
  ): Promise<{ review: ReviewDto; cached: boolean }> {
    return apiFetch<{ review: ReviewDto; cached: boolean }>(
      `/api/rooms/${encodeURIComponent(roomId)}/reviews`,
      { method: "POST", body: input },
    );
  },

  async get(roomId: string, reviewId: string): Promise<ReviewDto> {
    const data = await apiFetch<{ review: ReviewDto }>(
      `/api/rooms/${encodeURIComponent(roomId)}/reviews/${encodeURIComponent(reviewId)}`,
    );
    return data.review;
  },
};

export interface UpdateRoomPayload {
  name?: string;
  language?: LanguageId;
  visibility?: RoomVisibility;
}

// Re-exported so forms can share the exact payload keys the API expects.
export type { CreateRoomInput, UpdateRoomInput };
