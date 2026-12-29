"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Crown,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { Brand } from "@/components/brand";
import { JoinRoomModal, CreateRoomModal } from "@/components/dashboard/room-modals";
import { useToast } from "@/components/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { PageLoader } from "@/components/ui/fields";
import { getErrorMessage, roomsApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatRelativeTime } from "@/lib/format";
import { getLanguageLabel, getLanguageMeta } from "@/lib/languages";
import type { RoomRole, RoomSummary } from "@/lib/types";

const ROLE_VARIANT: Record<RoomRole, BadgeVariant> = {
  OWNER: "honey",
  EDITOR: "sky",
  VIEWER: "neutral",
};

function RoomCard({ room }: { room: RoomSummary }) {
  const meta = getLanguageMeta(room.language);

  return (
    <Link
      href={`/rooms/${room.id}`}
      className="group flex flex-col rounded-2xl border border-white/[0.08] bg-ink-900/70 p-5 transition hover:-translate-y-0.5 hover:border-honey-400/30 hover:bg-ink-850 hover:shadow-[0_18px_40px_-20px_rgba(0,0,0,0.8)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-zinc-50 transition group-hover:text-honey-100">
            {room.name}
          </h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Updated {formatRelativeTime(room.updatedAt) || "recently"}
          </p>
        </div>
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-xl font-mono text-[10px] font-bold"
          style={{ backgroundColor: `${meta.accent}1f`, color: meta.accent }}
          aria-hidden="true"
        >
          {meta.short}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <Badge variant="neutral">{getLanguageLabel(room.language)}</Badge>
        <Badge variant={room.visibility === "PUBLIC" ? "sky" : "neutral"}>
          {room.visibility === "PUBLIC" ? (
            <Globe className="size-3" aria-hidden="true" />
          ) : (
            <Lock className="size-3" aria-hidden="true" />
          )}
          {room.visibility === "PUBLIC" ? "Public" : "Private"}
        </Badge>
        <Badge variant={ROLE_VARIANT[room.role]}>
          {room.role === "OWNER" ? <Crown className="size-3" aria-hidden="true" /> : null}
          {room.role.charAt(0) + room.role.slice(1).toLowerCase()}
        </Badge>
      </div>

      <div className="mt-5 flex items-center gap-2 border-t border-white/[0.06] pt-4 text-xs text-zinc-500">
        <Users className="size-3.5" aria-hidden="true" />
        {room.memberCount} {room.memberCount === 1 ? "member" : "members"}
        <span className="ml-auto inline-flex items-center gap-1 font-medium text-honey-300 opacity-0 transition group-hover:opacity-100">
          Open room
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

function DashboardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading, signOut } = useAuth();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const inviteHandledRef = useRef(false);

  const inviteParam = searchParams.get("invite") ?? "";

  useEffect(() => {
    if (!authLoading && !user) {
      const next = inviteParam
        ? `/dashboard?invite=${encodeURIComponent(inviteParam)}`
        : "/dashboard";
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [authLoading, inviteParam, router, user]);

  useEffect(() => {
    if (inviteParam && user && !inviteHandledRef.current) {
      inviteHandledRef.current = true;
      setJoinOpen(true);
    }
  }, [inviteParam, user]);

  const roomsQuery = useQuery({
    queryKey: ["rooms"],
    queryFn: roomsApi.list,
    enabled: Boolean(user),
  });

  const rooms = useMemo(() => {
    const all = roomsQuery.data ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (room) =>
        room.name.toLowerCase().includes(term) ||
        getLanguageLabel(room.language).toLowerCase().includes(term),
    );
  }, [roomsQuery.data, search]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      router.replace("/");
      router.refresh();
    } catch (error) {
      toast({ title: "Could not sign out", description: getErrorMessage(error), variant: "error" });
      setSigningOut(false);
    }
  };

  if (authLoading || !user) {
    return <PageLoader label="Opening your dashboard…" />;
  }

  const ownedCount = (roomsQuery.data ?? []).filter((room) => room.role === "OWNER").length;

  return (
    <div className="bg-honey-glow relative min-h-dvh bg-ink-950">
      <div
        className="bg-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_at_top,black,transparent_65%)]"
        aria-hidden="true"
      />
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-ink-950/85 backdrop-blur">
        <div className="relative mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <Brand href="/" />
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-2.5 sm:inline-flex">
              <Avatar name={user.name} image={user.image} seed={user.id} size="sm" />
              <span className="max-w-[180px] truncate text-sm text-zinc-300">{user.name}</span>
              {user.isAnonymous ? <Badge variant="honey">Guest</Badge> : null}
            </span>
            <Button variant="secondary" size="sm" onClick={handleSignOut} loading={signingOut}>
              <LogOut className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
              Your rooms
            </h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              {roomsQuery.isLoading
                ? "Loading your collaborative spaces…"
                : `${roomsQuery.data?.length ?? 0} rooms · ${ownedCount} owned by you`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setJoinOpen(true)}>
              <KeyRound className="size-4" aria-hidden="true" />
              Join with invite
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              New room
            </Button>
          </div>
        </div>

        {user.isAnonymous ? (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-honey-400/20 bg-honey-400/[0.05] px-4 py-3.5 sm:flex-row sm:items-center">
            <Sparkles className="size-4 shrink-0 text-honey-300" aria-hidden="true" />
            <p className="flex-1 text-[13px] leading-relaxed text-honey-100">
              You are in a guest session. Rooms work fully, but signing out loses them — create a
              free account to keep your work.
            </p>
            <Link href="/register?next=%2Fdashboard" className={buttonClass({ size: "sm" })}>
              Create account
            </Link>
          </div>
        ) : null}

        <div className="relative mt-6 max-w-md">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            type="search"
            placeholder="Search rooms by name or language…"
            aria-label="Search rooms"
            className="h-10 w-full rounded-xl border border-white/10 bg-ink-925/80 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-honey-400/60 focus:outline-none focus:ring-2 focus:ring-honey-400/15"
          />
        </div>

        {roomsQuery.isLoading ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading rooms">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="animate-shimmer h-44 rounded-2xl" />
            ))}
          </div>
        ) : roomsQuery.isError ? (
          <div className="mt-6 rounded-2xl border border-red-400/25 bg-red-500/[0.06] p-5 text-sm text-red-200">
            <p className="font-semibold">Could not load your rooms</p>
            <p className="mt-1 text-red-300/90">{getErrorMessage(roomsQuery.error)}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => void roomsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : rooms.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-white/12 bg-ink-900/50 px-6 py-14 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-honey-400/10 ring-1 ring-honey-400/25">
              <Sparkles className="size-5 text-honey-300" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-zinc-50">
              {search.trim() ? "No rooms match your search" : "No rooms yet"}
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-zinc-400">
              {search.trim()
                ? "Try a different name or language — your rooms are still here."
                : "Create your first room, run the starter exercise, then invite a friend to pair on it."}
            </p>
            {!search.trim() ? (
              <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  Create a room
                </Button>
                <Button variant="secondary" onClick={() => setJoinOpen(true)}>
                  <KeyRound className="size-4" aria-hidden="true" />
                  Join with invite
                </Button>
              </div>
            ) : (
              <Button variant="secondary" size="sm" className="mt-5" onClick={() => setSearch("")}>
                Clear search
              </Button>
            )}
          </div>
        ) : (
          <div className={cn("mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3")}>
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} />
            ))}
          </div>
        )}
      </main>

      <CreateRoomModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <JoinRoomModal open={joinOpen} onClose={() => setJoinOpen(false)} initialCode={inviteParam} />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<PageLoader label="Opening your dashboard…" />}>
      <DashboardInner />
    </Suspense>
  );
}
