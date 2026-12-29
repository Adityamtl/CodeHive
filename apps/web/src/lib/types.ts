import type {
  ChatMessage,
  ExecutionDto,
  LanguageId,
  PresenceUser,
  ReviewDto,
  RoomRole,
  RoomVisibility,
} from "@codehive/contracts";

export type {
  ChatMessage,
  ExecutionDto,
  LanguageId,
  PresenceUser,
  ReviewDto,
  RoomRole,
  RoomVisibility,
};

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  isAnonymous?: boolean;
}

export interface RoomSummary {
  id: string;
  name: string;
  language: LanguageId;
  visibility: RoomVisibility;
  ownerId: string;
  role: RoomRole;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
}

export interface RoomMember {
  id: string;
  userId: string;
  name: string;
  image: string | null;
  role: RoomRole;
  joinedAt: string;
}

export interface RoomCapabilities {
  canEdit: boolean;
  canRun: boolean;
  canReview: boolean;
  canManage: boolean;
}

export interface RoomDetail {
  id: string;
  name: string;
  language: LanguageId;
  visibility: RoomVisibility;
  ownerId: string;
  role: RoomRole;
  createdAt: string;
  updatedAt: string;
  inviteCode?: string;
  members: RoomMember[];
  capabilities: RoomCapabilities;
}

export interface CollabTicket {
  ticket: string;
  documentName: string;
  expiresAt: string;
}
