import { z } from "zod";

export const MESSAGE_BODY_MAX_LENGTH = 2000;

export const sendMessageSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
  body: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(MESSAGE_BODY_MAX_LENGTH, `Message must be at most ${MESSAGE_BODY_MAX_LENGTH} characters`),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export interface PresenceUser {
  userId: string;
  name: string;
  image: string | null;
}

export interface PresenceUpdate {
  roomId: string;
  users: PresenceUser[];
}

export interface RoomJoined {
  roomId: string;
  users: PresenceUser[];
}

export interface RealtimeError {
  code: string;
  message: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  body: string;
  createdAt: string;
  author: {
    id: string;
    name: string;
    image: string | null;
  };
}

export type SocketAck = { ok: true } | { ok: false; error: RealtimeError };
export type SocketAckWith<T extends object> =
  ({ ok: true } & T) | { ok: false; error: RealtimeError };
