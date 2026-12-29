"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { getErrorMessage, roomsApi } from "@/lib/api";
import { LANGUAGE_CHOICES } from "@/lib/languages";
import { parseInviteInput } from "@/lib/format";
import type { LanguageId, RoomVisibility } from "@/lib/types";

import { useToast } from "../toast-provider";
import { Button } from "../ui/button";
import { Input, Select } from "../ui/fields";
import { Modal } from "../ui/modal";

export function CreateRoomModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [language, setLanguage] = useState<LanguageId>("javascript");
  const [visibility, setVisibility] = useState<RoomVisibility>("PRIVATE");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setLanguage("javascript");
      setVisibility("PRIVATE");
      setError(null);
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: () => roomsApi.create({ name: name.trim(), language, visibility }),
    onSuccess: (room) => {
      void queryClient.invalidateQueries({ queryKey: ["rooms"] });
      onClose();
      toast({ title: "Room created", description: `"${room.name}" is ready.`, variant: "success" });
      router.push(`/rooms/${room.id}`);
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Give the room a name first.");
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create a room"
      description="A private room starts with just you. Share the invite link when you are ready for collaborators."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-room-form" loading={mutation.isPending}>
            Create room
          </Button>
        </>
      }
    >
      <form id="create-room-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-400/25 bg-red-500/[0.06] px-3 py-2 text-xs text-red-200"
          >
            {error}
          </p>
        ) : null}
        <Input
          label="Room name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Algorithms practice"
          maxLength={60}
          autoFocus
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Language"
            value={language}
            onChange={(event) => setLanguage(event.target.value as LanguageId)}
          >
            {LANGUAGE_CHOICES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            label="Visibility"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as RoomVisibility)}
          >
            <option value="PRIVATE">Private — invite only</option>
            <option value="PUBLIC">Public — anyone can join</option>
          </Select>
        </div>
        <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs leading-relaxed text-zinc-500">
          The room opens with a small starter exercise you can run right away. Everyone joins as an
          editor unless the owner later changes their role to viewer.
        </p>
      </form>
    </Modal>
  );
}

export function JoinRoomModal({
  open,
  onClose,
  initialCode = "",
}: {
  open: boolean;
  onClose: () => void;
  initialCode?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [value, setValue] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initialCode);
      setError(null);
    }
  }, [open, initialCode]);

  const mutation = useMutation({
    mutationFn: (inviteCode: string) => roomsApi.joinByInvite(inviteCode),
    onSuccess: (room) => {
      void queryClient.invalidateQueries({ queryKey: ["rooms"] });
      onClose();
      toast({
        title: "Joined room",
        description: `"${room.name}" added to your dashboard.`,
        variant: "success",
      });
      router.push(`/rooms/${room.id}`);
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = parseInviteInput(value);
    if (!code) {
      setError("Paste an invite link or code first.");
      return;
    }
    setError(null);
    mutation.mutate(code);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Join with an invite"
      description="Paste the full invite link or just the code. You will join as an editor."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="join-room-form" loading={mutation.isPending}>
            Join room
          </Button>
        </>
      }
    >
      <form id="join-room-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-red-400/25 bg-red-500/[0.06] px-3 py-2 text-xs text-red-200"
          >
            {error}
          </p>
        ) : null}
        <Input
          label="Invite link or code"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="https://…/dashboard?invite=…"
          autoFocus
          hint="24-character code works too"
        />
      </form>
    </Modal>
  );
}
