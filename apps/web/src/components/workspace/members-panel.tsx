"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Crown, UserMinus } from "lucide-react";
import { useState } from "react";

import { getErrorMessage, roomsApi } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import type { AssignableRoomRole } from "@codehive/contracts";
import type { RoomDetail, RoomRole } from "@/lib/types";

import { useToast } from "../toast-provider";
import { Avatar } from "../ui/avatar";
import { Badge, type BadgeVariant } from "../ui/badge";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";

const ROLE_META: Record<RoomRole, { label: string; variant: BadgeVariant }> = {
  OWNER: { label: "Owner", variant: "honey" },
  EDITOR: { label: "Editor", variant: "sky" },
  VIEWER: { label: "Viewer", variant: "neutral" },
};

export function MembersPanel({ room, currentUserId }: { room: RoomDetail; currentUserId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [removeTargetId, setRemoveTargetId] = useState<string | null>(null);
  const isOwner = room.capabilities.canManage;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["room", room.id] });
    void queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: AssignableRoomRole }) =>
      roomsApi.updateMemberRole(room.id, memberId, role),
    onSuccess: (_data, variables) => {
      invalidate();
      const member = room.members.find((item) => item.id === variables.memberId);
      toast({
        title: "Role updated",
        description: `${member?.name ?? "Member"} is now a ${variables.role.toLowerCase()}.`,
        variant: "success",
      });
    },
    onError: (error) =>
      toast({
        title: "Could not update role",
        description: getErrorMessage(error),
        variant: "error",
      }),
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => roomsApi.removeMember(room.id, memberId),
    onSuccess: (_data, memberId) => {
      const member = room.members.find((item) => item.id === memberId);
      invalidate();
      setRemoveTargetId(null);
      toast({
        title: "Member removed",
        description: `${member?.name ?? "Member"} left the room.`,
        variant: "success",
      });
    },
    onError: (error) =>
      toast({
        title: "Could not remove member",
        description: getErrorMessage(error),
        variant: "error",
      }),
  });

  const removeTarget = room.members.find((member) => member.id === removeTargetId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-white/[0.07] px-4 py-3">
        <h3 className="text-sm font-semibold text-zinc-100">Members</h3>
        <p className="mt-0.5 text-xs text-zinc-500">
          {room.members.length} {room.members.length === 1 ? "person" : "people"} in this room
          {isOwner ? " · you manage roles" : ""}
        </p>
      </div>

      <ul className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5">
        {room.members.map((member) => {
          const role = ROLE_META[member.role];
          const isSelf = member.userId === currentUserId;
          const canManageMember = isOwner && member.role !== "OWNER" && !isSelf;
          const pending =
            (roleMutation.isPending && roleMutation.variables?.memberId === member.id) ||
            (removeMutation.isPending && removeMutation.variables === member.id);

          return (
            <li
              key={member.id}
              className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-white/[0.03]"
            >
              <Avatar name={member.name} image={member.image} seed={member.userId} size="md" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-medium text-zinc-100">
                  <span className="truncate">{member.name}</span>
                  {member.role === "OWNER" ? (
                    <Crown className="size-3.5 shrink-0 text-honey-400" aria-label="Room owner" />
                  ) : null}
                  {isSelf ? (
                    <span className="text-[11px] font-normal text-zinc-500">(you)</span>
                  ) : null}
                </p>
                <p className="text-[11px] text-zinc-500">
                  Joined {formatRelativeTime(member.joinedAt) || "recently"}
                </p>
              </div>
              <Badge variant={role.variant}>{role.label}</Badge>

              {canManageMember ? (
                <div className="flex items-center gap-1.5">
                  <select
                    value={member.role === "OWNER" ? "EDITOR" : member.role}
                    disabled={pending}
                    aria-label={`Role for ${member.name}`}
                    onChange={(event) =>
                      roleMutation.mutate({
                        memberId: member.id,
                        role: event.target.value as AssignableRoomRole,
                      })
                    }
                    className="h-8 rounded-lg border border-white/10 bg-ink-925 px-2 text-xs text-zinc-200 focus:border-honey-400/60 focus:outline-none disabled:opacity-60"
                  >
                    <option value="EDITOR">Editor</option>
                    <option value="VIEWER">Viewer</option>
                  </select>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    disabled={pending}
                    onClick={() => setRemoveTargetId(member.id)}
                    aria-label={`Remove ${member.name}`}
                    title="Remove from room"
                    className="text-zinc-500 hover:bg-red-500/10 hover:text-red-300"
                  >
                    <UserMinus className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <Modal
        open={removeTarget !== null}
        onClose={() => setRemoveTargetId(null)}
        title="Remove member?"
        description={
          removeTarget
            ? `${removeTarget.name} will lose access to this room immediately and their live editing session will end on reconnect.`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemoveTargetId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={removeMutation.isPending}
              onClick={() => removeTarget && removeMutation.mutate(removeTarget.id)}
            >
              Remove member
            </Button>
          </>
        }
      />
    </div>
  );
}
