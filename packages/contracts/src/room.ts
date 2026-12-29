import { z } from "zod";
import { DEFAULT_LANGUAGE, languageSchema } from "./languages.js";

export const ROOM_ROLES = ["OWNER", "EDITOR", "VIEWER"] as const;
export const roomRoleSchema = z.enum(ROOM_ROLES);
export type RoomRole = z.infer<typeof roomRoleSchema>;

export const ROOM_VISIBILITIES = ["PRIVATE", "PUBLIC"] as const;
export const roomVisibilitySchema = z.enum(ROOM_VISIBILITIES);
export type RoomVisibility = z.infer<typeof roomVisibilitySchema>;

export const ASSIGNABLE_ROOM_ROLES = ["EDITOR", "VIEWER"] as const;
export const assignableRoomRoleSchema = z.enum(ASSIGNABLE_ROOM_ROLES);
export type AssignableRoomRole = z.infer<typeof assignableRoomRoleSchema>;

export const ROOM_NAME_MAX_LENGTH = 60;
export const INVITE_CODE_LENGTH = 24;

export const roomNameSchema = z
  .string()
  .trim()
  .min(1, "Room name is required")
  .max(ROOM_NAME_MAX_LENGTH, `Room name must be at most ${ROOM_NAME_MAX_LENGTH} characters`);

export const createRoomSchema = z.object({
  name: roomNameSchema,
  language: languageSchema.default(DEFAULT_LANGUAGE),
  visibility: roomVisibilitySchema.default("PRIVATE"),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z
  .object({
    name: roomNameSchema,
    language: languageSchema,
    visibility: roomVisibilitySchema,
  })
  .partial()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: "At least one field must be provided",
  });
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const roomIdParamsSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
});
export type RoomIdParams = z.infer<typeof roomIdParamsSchema>;

export const joinRoomSchema = z.object({
  inviteCode: z
    .string()
    .trim()
    .length(INVITE_CODE_LENGTH, "Invalid invite code")
    .regex(/^[A-Za-z0-9_-]+$/, "Invalid invite code"),
});
export type JoinRoomInput = z.infer<typeof joinRoomSchema>;

export const updateMemberRoleSchema = z.object({
  role: assignableRoomRoleSchema,
});
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const memberParamsSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
  memberId: z.string().trim().min(1).max(64),
});
export type MemberParams = z.infer<typeof memberParamsSchema>;

export const socketRoomSchema = z.object({
  roomId: z.string().trim().min(1).max(64),
});

export const SOCKET_EVENTS = {
  ROOM_JOIN: "room:join",
  ROOM_LEAVE: "room:leave",
  ROOM_JOINED: "room:joined",
  ROOM_ERROR: "room:error",
  MESSAGE_CREATED: "message:created",
  MESSAGE_SEND: "message:send",
  PRESENCE_UPDATE: "presence:update",
} as const;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
