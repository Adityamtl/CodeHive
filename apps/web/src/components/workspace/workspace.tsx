"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessagesSquare,
  Settings2,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { ApiError, getErrorMessage, roomsApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { getLanguageLabel, getLanguageMeta, LANGUAGE_CHOICES } from "@/lib/languages";
import type { LanguageId, RoomVisibility } from "@/lib/types";

import { useAuth } from "../auth-provider";
import type { CodeEditorHandle, CollabSyncState } from "../code-editor";
import { useToast } from "../toast-provider";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input, Select } from "../ui/fields";
import { Modal } from "../ui/modal";
import { ChatPanel } from "./chat-panel";
import { MembersPanel } from "./members-panel";
import { ReviewPanel } from "./review-panel";
import { RunPanel } from "./run-panel";
import { useRoomRealtime } from "./use-room-realtime";

const CodeEditor = dynamic(() => import("../code-editor").then((mod) => mod.CodeEditor), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center gap-2 text-sm text-zinc-400">
      <Loader2 className="size-4 animate-spin text-honey-400" aria-hidden="true" />
      Loading editor…
    </div>
  ),
});

type SidebarTab = "chat" | "review" | "members";

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  EDITOR: "Editor",
  VIEWER: "Viewer",
};

function syncBadge(state: CollabSyncState) {
  switch (state) {
    case "synced":
      return { label: "Live · synced", variant: "green" as const, dot: true };
    case "readonly":
      return { label: "Live · view only", variant: "sky" as const, dot: true };
    case "disconnected":
      return { label: "Reconnecting…", variant: "honey" as const, dot: true };
    case "error":
      return { label: "Sync error", variant: "red" as const, dot: false };
    default:
      return { label: "Connecting…", variant: "neutral" as const, dot: true };
  }
}

export function Workspace({ roomId }: { roomId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isLoading: authLoading, refresh } = useAuth();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<SidebarTab>("chat");
  const [syncState, setSyncState] = useState<CollabSyncState>("connecting");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [joiningPublic, setJoiningPublic] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const editorHandleRef = useRef<CodeEditorHandle | null>(null);
  const redirectedRef = useRef(false);

  const roomQuery = useQuery({
    queryKey: ["room", roomId],
    queryFn: () => roomsApi.get(roomId),
    enabled: Boolean(user) && roomId.length > 0,
    refetchInterval: 10_000,
    retry: false,
  });

  const room = roomQuery.data;
  const roomError = roomQuery.error;
  const isNotFound =
    roomError instanceof ApiError && (roomError.status === 404 || roomError.code === "NOT_FOUND");
  const isUnauthorized =
    roomError instanceof ApiError &&
    (roomError.status === 401 || roomError.code === "UNAUTHORIZED");

  useEffect(() => {
    if (!authLoading && !user && !redirectedRef.current) {
      redirectedRef.current = true;
      router.replace(`/login?next=${encodeURIComponent(`/rooms/${roomId}`)}`);
    }
  }, [authLoading, roomId, router, user]);

  useEffect(() => {
    if (isUnauthorized) {
      void refresh().then((nextUser) => {
        if (!nextUser && !redirectedRef.current) {
          redirectedRef.current = true;
          router.replace(`/login?next=${encodeURIComponent(`/rooms/${roomId}`)}`);
        } else if (nextUser) {
          void roomQuery.refetch();
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUnauthorized]);

  const realtime = useRoomRealtime(roomId, Boolean(user && room && !isNotFound));

  const getCode = useCallback(() => editorHandleRef.current?.getValue() ?? "", []);
  const jumpToLine = useCallback((line: number) => {
    editorHandleRef.current?.revealLine(line);
  }, []);
  const handleEditorReady = useCallback((handle: CodeEditorHandle | null) => {
    editorHandleRef.current = handle;
  }, []);
  const handleSyncChange = useCallback((state: CollabSyncState) => {
    setSyncState(state);
  }, []);

  const invalidateRoom = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["room", roomId] });
    void queryClient.invalidateQueries({ queryKey: ["rooms"] });
  }, [queryClient, roomId]);

  const rotateMutation = useMutation({
    mutationFn: () => roomsApi.rotateInvite(roomId),
    onSuccess: () => {
      invalidateRoom();
      setCopied(null);
      toast({
        title: "Invite link rotated",
        description: "The old invite code no longer works.",
        variant: "success",
      });
    },
    onError: (error) =>
      toast({
        title: "Could not rotate invite",
        description: getErrorMessage(error),
        variant: "error",
      }),
  });

  const leaveMutation = useMutation({
    mutationFn: () => roomsApi.leave(roomId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["rooms"] });
      toast({ title: "You left the room", variant: "success" });
      router.push("/dashboard");
    },
    onError: (error) =>
      toast({
        title: "Could not leave room",
        description: getErrorMessage(error),
        variant: "error",
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => roomsApi.remove(roomId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["rooms"] });
      toast({ title: "Room deleted", variant: "success" });
      router.push("/dashboard");
    },
    onError: (error) =>
      toast({
        title: "Could not delete room",
        description: getErrorMessage(error),
        variant: "error",
      }),
  });

  const joinPublic = async () => {
    setJoiningPublic(true);
    try {
      await roomsApi.joinPublic(roomId);
      invalidateRoom();
      toast({
        title: "Welcome to the room",
        description: "You joined as an editor.",
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "Could not join this room",
        description:
          error instanceof ApiError && error.status === 403
            ? "This room is invite-only. Ask the owner for an invite link."
            : getErrorMessage(error),
        variant: "error",
      });
    } finally {
      setJoiningPublic(false);
    }
  };

  const copyText = async (value: string, kind: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      toast({
        title: "Copy failed",
        description: "Select the text and copy it manually.",
        variant: "error",
      });
    }
  };

  const presenceMembers = useMemo(() => {
    if (!room) return [];
    const byUser = new Map(room.members.map((member) => [member.userId, member]));
    return realtime.presence
      .map(
        (person) =>
          byUser.get(person.userId) ?? {
            userId: person.userId,
            name: person.name,
            image: person.image,
          },
      )
      .filter(
        (person, index, arr) => arr.findIndex((item) => item.userId === person.userId) === index,
      );
  }, [realtime.presence, room]);

  if (authLoading || (!user && !roomError)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink-950 text-sm text-zinc-400">
        <Loader2 className="mr-2 size-4 animate-spin text-honey-400" aria-hidden="true" />
        Opening room…
      </div>
    );
  }

  if (isNotFound) {
    return (
      <CenterState
        title="Room not found"
        description="This room does not exist, was deleted, or is private and you are not a member yet. If it is public, you can join instantly as an editor."
        actions={
          <>
            <Button variant="secondary" onClick={() => router.push("/dashboard")}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to dashboard
            </Button>
            <Button onClick={joinPublic} loading={joiningPublic}>
              Join public room
            </Button>
          </>
        }
      />
    );
  }

  if (roomQuery.isLoading || !room) {
    return (
      <div className="flex min-h-dvh flex-col bg-ink-950" aria-label="Loading room">
        <div className="h-14 border-b border-white/[0.07] bg-ink-900/80" />
        <div className="grid flex-1 gap-3 p-3 lg:grid-cols-[1fr_380px]">
          <div className="animate-shimmer rounded-2xl" />
          <div className="animate-shimmer hidden rounded-2xl lg:block" />
        </div>
        {roomQuery.isError && !isNotFound ? (
          <div className="fixed inset-x-0 bottom-0 flex justify-center p-4">
            <div className="flex items-center gap-3 rounded-xl border border-red-400/25 bg-ink-900 px-4 py-3 text-sm text-red-200 shadow-2xl">
              <span>{getErrorMessage(roomError)}</span>
              <Button size="sm" variant="secondary" onClick={() => void roomQuery.refetch()}>
                Retry
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const meta = getLanguageMeta(room.language);
  const badge = syncBadge(syncState);
  const inviteLink = room.inviteCode
    ? `${window.location.origin}/dashboard?invite=${encodeURIComponent(room.inviteCode)}`
    : "";
  const connectionLabel =
    realtime.connection === "joined"
      ? "Live"
      : realtime.connection === "connecting"
        ? "Connecting…"
        : "Reconnecting…";

  const tabs: { id: SidebarTab; label: string; icon: typeof MessagesSquare }[] = [
    { id: "chat", label: "Chat", icon: MessagesSquare },
    { id: "review", label: "AI Review", icon: Sparkles },
    { id: "members", label: `Members (${room.members.length})`, icon: Users },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-ink-950 lg:h-dvh lg:overflow-hidden">
      <header className="z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.07] bg-ink-900/90 px-3 py-2 backdrop-blur sm:px-4">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-zinc-100"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Rooms</span>
        </Link>

        <div className="min-w-0">
          <h1 className="flex items-center gap-2 truncate text-sm font-semibold text-zinc-50">
            <span className="truncate">{room.name}</span>
          </h1>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: meta.accent }}
                aria-hidden="true"
              />
              {getLanguageLabel(room.language)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {room.visibility === "PUBLIC" ? (
                <Globe className="size-3" aria-hidden="true" />
              ) : (
                <Lock className="size-3" aria-hidden="true" />
              )}
              {room.visibility === "PUBLIC" ? "Public" : "Private"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{ROLE_LABEL[room.role] ?? room.role}</span>
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Badge
            variant={badge.variant}
            dot={badge.dot}
            className="hidden xs:inline-flex sm:inline-flex"
          >
            {badge.label}
          </Badge>

          {presenceMembers.length > 0 ? (
            <div className="flex -space-x-2" aria-label={`${presenceMembers.length} people online`}>
              {presenceMembers.slice(0, 5).map((person) => (
                <Avatar
                  key={person.userId}
                  name={person.name}
                  image={person.image}
                  seed={person.userId}
                  size="sm"
                  className="ring-2 ring-ink-900"
                />
              ))}
              {presenceMembers.length > 5 ? (
                <span className="inline-flex size-7 items-center justify-center rounded-full bg-ink-700 text-[10px] font-semibold text-zinc-200 ring-2 ring-ink-900">
                  +{presenceMembers.length - 5}
                </span>
              ) : null}
            </div>
          ) : null}

          {room.capabilities.canManage && room.inviteCode ? (
            <Button variant="secondary" size="sm" onClick={() => setInviteOpen(true)}>
              <KeyRound className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Invite</span>
            </Button>
          ) : null}

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setActiveTab("members")}
            className="lg:hidden"
          >
            <Users className="size-3.5" aria-hidden="true" />
            Members
          </Button>

          {room.capabilities.canManage ? (
            <Button variant="secondary" size="sm" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </Button>
          ) : null}

          {room.role !== "OWNER" ? (
            <Button
              variant="outlineDanger"
              size="sm"
              onClick={() => setLeaveOpen(true)}
              title="Leave this room"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Leave</span>
            </Button>
          ) : null}
        </div>
      </header>

      {room.role === "VIEWER" ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-sky-400/15 bg-sky-400/[0.05] px-4 py-2 text-xs text-sky-200">
          <Eye className="size-3.5 shrink-0" aria-hidden="true" />
          You are viewing as a <strong>viewer</strong> — editing, running and requesting reviews are
          disabled. Chat stays open.
        </div>
      ) : null}

      {realtime.realtimeError && realtime.connection === "error" ? (
        <div className="shrink-0 border-b border-red-400/20 bg-red-500/[0.06] px-4 py-2 text-xs text-red-200">
          Chat connection issue: {realtime.realtimeError}
        </div>
      ) : null}

      <main className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_384px] lg:overflow-hidden">
        <section className="flex min-h-[540px] flex-col lg:min-h-0 lg:h-full">
          <div className="flex items-center gap-2 border-b border-white/[0.07] bg-ink-925/70 px-3 py-1.5 font-mono text-[11px] text-zinc-400 sm:px-4">
            <span className="size-2 rounded-full bg-red-400/70" aria-hidden="true" />
            <span className="size-2 rounded-full bg-honey-400/70" aria-hidden="true" />
            <span className="size-2 rounded-full bg-emerald-400/70" aria-hidden="true" />
            <span className="ml-2 text-zinc-300">main.{meta.extension}</span>
            <span className="ml-auto hidden text-zinc-600 sm:inline">
              {room.capabilities.canEdit ? "All changes sync live" : "Read-only"}
            </span>
          </div>

          <div className="min-h-[380px] flex-1 lg:min-h-0" data-code-editor>
            <CodeEditor
              key={`${room.id}:${room.role}`}
              roomId={room.id}
              language={room.language}
              readOnly={!room.capabilities.canEdit}
              isOwner={room.role === "OWNER"}
              currentUser={user!}
              onSyncChange={handleSyncChange}
              onEditorReady={handleEditorReady}
            />
          </div>

          <div className="max-h-[380px] shrink-0 lg:max-h-none lg:basis-[min(340px,36dvh)]">
            <RunPanel
              roomId={room.id}
              language={room.language}
              canRun={room.capabilities.canRun}
              getCode={getCode}
            />
          </div>
        </section>

        <aside className="flex min-h-[520px] flex-col border-t border-white/[0.07] bg-ink-900/60 lg:h-full lg:min-h-0 lg:border-l lg:border-t-0">
          <div
            className="flex shrink-0 gap-1 border-b border-white/[0.07] p-2"
            role="tablist"
            aria-label="Room panels"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition",
                    active
                      ? "bg-honey-400/15 text-honey-100 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.25)]"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span className="hidden min-[400px]:inline">{tab.label}</span>
                  <span className="min-[400px]:hidden">
                    {tab.id === "members" ? "Team" : tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1">
            {activeTab === "chat" ? (
              <ChatPanel
                messages={realtime.messages}
                currentUserId={user!.id}
                connectionLabel={connectionLabel}
                historyError={realtime.historyError}
                isHistoryLoading={realtime.isHistoryLoading}
                onSend={realtime.sendMessage}
              />
            ) : activeTab === "review" ? (
              <ReviewPanel
                roomId={room.id}
                language={room.language}
                canReview={room.capabilities.canReview}
                getCode={getCode}
                onJumpToLine={jumpToLine}
              />
            ) : (
              <MembersPanel room={room} currentUserId={user!.id} />
            )}
          </div>
        </aside>
      </main>

      <InviteModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        inviteCode={room.inviteCode ?? ""}
        inviteLink={inviteLink}
        copied={copied}
        onCopy={copyText}
        onRotate={() => rotateMutation.mutate()}
        rotating={rotateMutation.isPending}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        room={room}
        onSaved={invalidateRoom}
        onDeleteClick={() => {
          setSettingsOpen(false);
          setDeleteOpen(true);
        }}
      />

      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="Leave this room?"
        description="You will lose access to the code, chat and run history. The owner can invite you back anytime."
        footer={
          <>
            <Button variant="secondary" onClick={() => setLeaveOpen(false)}>
              Stay in room
            </Button>
            <Button
              variant="danger"
              loading={leaveMutation.isPending}
              onClick={() => leaveMutation.mutate()}
            >
              Leave room
            </Button>
          </>
        }
      />

      <DeleteRoomModal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        roomName={room.name}
        deleting={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

function CenterState({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions: React.ReactNode;
}) {
  return (
    <div className="bg-honey-glow flex min-h-dvh items-center justify-center bg-ink-950 px-4">
      <div className="animate-fade-up w-full max-w-md rounded-2xl border border-white/10 bg-ink-900/90 p-6 text-center shadow-2xl shadow-black/50 sm:p-8">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-honey-400/10 ring-1 ring-honey-400/25">
          <Lock className="size-5 text-honey-300" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-zinc-50">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">{description}</p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">{actions}</div>
      </div>
    </div>
  );
}

function InviteModal({
  open,
  onClose,
  inviteCode,
  inviteLink,
  copied,
  onCopy,
  onRotate,
  rotating,
}: {
  open: boolean;
  onClose: () => void;
  inviteCode: string;
  inviteLink: string;
  copied: "code" | "link" | null;
  onCopy: (value: string, kind: "code" | "link") => Promise<void>;
  onRotate: () => void;
  rotating: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite to this room"
      description="Anyone with this link or code joins as an editor. Rotate it if it ever leaks — the old code stops working instantly."
      size="lg"
      footer={
        <>
          <Button
            variant="outlineDanger"
            onClick={onRotate}
            loading={rotating}
            className="sm:mr-auto"
          >
            <KeyRound className="size-4" aria-hidden="true" />
            Rotate invite
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="invite-link" className="mb-1.5 block text-xs font-medium text-zinc-300">
            Invite link
          </label>
          <div className="flex gap-2">
            <input
              id="invite-link"
              readOnly
              value={inviteLink}
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-ink-925/80 px-3.5 font-mono text-xs text-zinc-200 focus:border-honey-400/60 focus:outline-none"
            />
            <Button variant="secondary" onClick={() => void onCopy(inviteLink, "link")}>
              {copied === "link" ? (
                <Check className="size-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied === "link" ? "Copied" : "Copy link"}
            </Button>
          </div>
        </div>
        <div>
          <label htmlFor="invite-code" className="mb-1.5 block text-xs font-medium text-zinc-300">
            Or share the code
          </label>
          <div className="flex gap-2">
            <input
              id="invite-code"
              readOnly
              value={inviteCode}
              onFocus={(event) => event.currentTarget.select()}
              className="h-10 min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-ink-925/80 px-3.5 font-mono text-xs tracking-wider text-honey-100 focus:border-honey-400/60 focus:outline-none"
            />
            <Button variant="secondary" onClick={() => void onCopy(inviteCode, "code")}>
              {copied === "code" ? (
                <Check className="size-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied === "code" ? "Copied" : "Copy code"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function SettingsModal({
  open,
  onClose,
  room,
  onSaved,
  onDeleteClick,
}: {
  open: boolean;
  onClose: () => void;
  room: import("@/lib/types").RoomDetail;
  onSaved: () => void;
  onDeleteClick: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(room.name);
  const [language, setLanguage] = useState<LanguageId>(room.language);
  const [visibility, setVisibility] = useState<RoomVisibility>(room.visibility);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(room.name);
      setLanguage(room.language);
      setVisibility(room.visibility);
      setError(null);
    }
  }, [open, room.language, room.name, room.visibility]);

  const mutation = useMutation({
    mutationFn: () =>
      roomsApi.update(room.id, {
        ...(name.trim() !== room.name ? { name: name.trim() } : {}),
        ...(language !== room.language ? { language } : {}),
        ...(visibility !== room.visibility ? { visibility } : {}),
      }),
    onSuccess: () => {
      onSaved();
      onClose();
      toast({ title: "Room settings saved", variant: "success" });
    },
    onError: (err) => setError(getErrorMessage(err)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Room name is required.");
      return;
    }
    if (name.trim() === room.name && language === room.language && visibility === room.visibility) {
      onClose();
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Room settings"
      description="Renaming and language changes apply to everyone in the room instantly."
      footer={
        <>
          <span className="sm:mr-auto">
            <Button variant="outlineDanger" size="sm" onClick={onDeleteClick}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Delete room
            </Button>
          </span>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="room-settings-form" loading={mutation.isPending}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="room-settings-form" onSubmit={submit} className="space-y-4" noValidate>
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
          maxLength={60}
          placeholder="Untitled room"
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
        <p className="text-xs leading-relaxed text-zinc-500">
          Switching language re-highlights the editor for everyone. Existing code is kept as-is.
        </p>
      </form>
    </Modal>
  );
}

function DeleteRoomModal({
  open,
  onClose,
  roomName,
  deleting,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  roomName: string;
  deleting: boolean;
  onConfirm: () => void;
}) {
  const [confirmText, setConfirmText] = useState("");

  useEffect(() => {
    if (open) setConfirmText("");
  }, [open]);

  const matches = confirmText.trim() === roomName;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Delete this room?"
      description="This permanently deletes the room, its code, chat, runs and reviews for everyone. This cannot be undone."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep room
          </Button>
          <Button variant="danger" disabled={!matches} loading={deleting} onClick={onConfirm}>
            <Trash2 className="size-4" aria-hidden="true" />
            Delete forever
          </Button>
        </>
      }
    >
      <Input
        label={`Type “${roomName}” to confirm`}
        value={confirmText}
        onChange={(event) => setConfirmText(event.target.value)}
        placeholder={roomName}
        autoComplete="off"
      />
    </Modal>
  );
}
