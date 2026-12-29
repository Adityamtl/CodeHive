"use client";

import type { ReviewDto, ReviewFinding } from "@codehive/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { getErrorMessage, reviewsApi } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";
import type { LanguageId } from "@/lib/types";

import { useToast } from "../toast-provider";
import { Badge, type BadgeVariant } from "../ui/badge";
import { Button } from "../ui/button";

const TERMINAL = new Set(["COMPLETED", "FAILED", "CANCELLED"]);

const SEVERITY_META: Record<
  ReviewFinding["severity"],
  { label: string; variant: BadgeVariant; icon: typeof Info; classes: string }
> = {
  error: {
    label: "Error",
    variant: "red",
    icon: AlertCircle,
    classes: "border-red-400/20 bg-red-500/[0.05]",
  },
  warning: {
    label: "Warning",
    variant: "honey",
    icon: AlertTriangle,
    classes: "border-honey-400/20 bg-honey-400/[0.04]",
  },
  info: {
    label: "Info",
    variant: "sky",
    icon: Info,
    classes: "border-sky-400/20 bg-sky-400/[0.04]",
  },
};

function statusMeta(status: ReviewDto["status"]): { label: string; variant: BadgeVariant } {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", variant: "green" };
    case "FAILED":
      return { label: "Failed", variant: "red" };
    case "CANCELLED":
      return { label: "Cancelled", variant: "neutral" };
    case "RUNNING":
      return { label: "Reviewing", variant: "sky" };
    default:
      return { label: "Queued", variant: "honey" };
  }
}

export function ReviewPanel({
  roomId,
  language,
  canReview,
  getCode,
  onJumpToLine,
}: {
  roomId: string;
  language: LanguageId;
  canReview: boolean;
  getCode: () => string;
  onJumpToLine: (line: number) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cachedNotice, setCachedNotice] = useState(false);

  const query = useQuery({
    queryKey: ["reviews", roomId],
    queryFn: () => reviewsApi.list(roomId),
    refetchInterval: (state) => {
      const data = state.state.data;
      return data?.some((item) => !TERMINAL.has(item.status)) ? 1000 : 8000;
    },
  });

  const reviews = query.data ?? [];
  const selected = reviews.find((item) => item.id === selectedId) ?? reviews[0] ?? null;

  useEffect(() => {
    if (selectedId && !reviews.some((item) => item.id === selectedId)) {
      setSelectedId(reviews[0]?.id ?? null);
    }
  }, [reviews, selectedId]);

  const createMutation = useMutation({
    mutationFn: () => {
      const code = getCode();
      if (!code.trim()) throw new Error("Write some code before requesting a review.");
      return reviewsApi.create(roomId, { language, code });
    },
    onSuccess: ({ review, cached }) => {
      setSelectedId(review.id);
      setCachedNotice(cached);
      void queryClient.invalidateQueries({ queryKey: ["reviews", roomId] });
      toast({
        title: cached ? "Showing cached review" : "Review queued",
        description: cached
          ? "Identical code was already reviewed in this room."
          : "The AI reviewer is looking at the current code.",
        variant: cached ? "info" : "success",
      });
    },
    onError: (error) => {
      toast({
        title: "Could not start review",
        description: getErrorMessage(error),
        variant: "error",
      });
    },
  });

  const meta = selected ? statusMeta(selected.status) : null;
  const pending = selected ? !TERMINAL.has(selected.status) : false;
  const notConfigured = selected?.error?.includes("GROQ_API_KEY") ?? false;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-white/[0.07] px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-honey-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-zinc-100">AI review</h3>
          {meta ? (
            <Badge variant={meta.variant} dot={pending}>
              {meta.label}
            </Badge>
          ) : null}
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => createMutation.mutate()}
            loading={createMutation.isPending}
            disabled={!canReview}
            title={canReview ? "Review the current code" : "Viewers cannot request reviews"}
          >
            Review code
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-zinc-500">
          Reviews the code exactly as it is now. Re-running the same code shows the cached result.
        </p>
        {cachedNotice ? (
          <p className="rounded-lg border border-honey-400/20 bg-honey-400/[0.06] px-2.5 py-1.5 text-[11px] text-honey-200">
            Cached review — this exact code was already reviewed in this room.
          </p>
        ) : null}
        {!canReview ? (
          <p className="text-[11px] text-zinc-500">View-only access: reviews are read-only.</p>
        ) : null}
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {query.isLoading ? (
          <div className="space-y-2" aria-label="Loading reviews">
            <div className="animate-shimmer h-20 rounded-xl" />
            <div className="animate-shimmer h-28 rounded-xl" />
          </div>
        ) : query.isError ? (
          <div className="rounded-xl border border-red-400/20 bg-red-500/[0.06] px-3 py-2.5 text-xs text-red-200">
            Could not load reviews.{" "}
            <button
              type="button"
              className="font-semibold underline underline-offset-2 hover:text-white"
              onClick={() => void query.refetch()}
            >
              Retry
            </button>
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
            <Sparkles className="mx-auto size-6 text-zinc-600" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-zinc-300">No reviews yet</p>
            <p className="mx-auto mt-1 max-w-[240px] text-xs leading-relaxed text-zinc-500">
              Ask the reviewer to check the current editor contents for bugs and risky patterns.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Review history">
              {reviews.slice(0, 8).map((review) => {
                const itemMeta = statusMeta(review.status);
                const active = selected?.id === review.id;
                return (
                  <button
                    key={review.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedId(review.id);
                      setCachedNotice(false);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? "border-honey-400/50 bg-honey-400/15 text-honey-100"
                        : "border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                    title={formatRelativeTime(review.createdAt)}
                  >
                    {itemMeta.label} · {formatRelativeTime(review.createdAt)}
                  </button>
                );
              })}
            </div>

            {selected ? (
              <div className="space-y-3">
                {pending ? (
                  <div className="flex items-center gap-2 rounded-xl border border-sky-400/20 bg-sky-400/[0.05] px-3 py-2.5 text-xs text-sky-200">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    {selected.status === "QUEUED"
                      ? "Waiting for the reviewer…"
                      : "Reviewer is reading your code…"}
                  </div>
                ) : null}

                {selected.error ? (
                  <div className="rounded-xl border border-red-400/25 bg-red-500/[0.06] px-3 py-2.5 text-xs leading-relaxed text-red-200">
                    <p className="font-semibold">
                      {notConfigured ? "AI review unavailable" : "Review failed"}
                    </p>
                    <p className="mt-1 text-red-300/90">{selected.error}</p>
                    {notConfigured ? (
                      <p className="mt-1 text-[11px] text-red-300/70">
                        Set GROQ_API_KEY on the worker to enable reviews.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {selected.summary ? (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Summary
                    </p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-200">
                      {selected.summary}
                    </p>
                  </div>
                ) : null}

                {selected.status === "COMPLETED" && (selected.findings?.length ?? 0) === 0 ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] px-3.5 py-3 text-[13px] text-emerald-200">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>No issues found. Nice — the reviewer had nothing to flag.</span>
                  </div>
                ) : null}

                {selected.findings?.map((finding, index) => {
                  const severity = SEVERITY_META[finding.severity];
                  const Icon = severity.icon;
                  return (
                    <article
                      key={`${selected.id}-${index}`}
                      className={`rounded-xl border px-3.5 py-3 ${severity.classes}`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className="size-3.5 shrink-0 text-zinc-300" aria-hidden="true" />
                        <Badge variant={severity.variant}>{severity.label}</Badge>
                        {finding.line ? (
                          <button
                            type="button"
                            onClick={() => onJumpToLine(finding.line!)}
                            className="ml-auto rounded-md border border-white/10 bg-black/30 px-2 py-0.5 font-mono text-[11px] text-honey-200 transition hover:border-honey-400/40 hover:text-honey-100"
                            title={`Jump to line ${finding.line}`}
                          >
                            Line {finding.line}
                          </button>
                        ) : null}
                      </div>
                      <h4 className="mt-2 text-[13px] font-semibold text-zinc-100">
                        {finding.title}
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-400">{finding.detail}</p>
                      {finding.suggestion ? (
                        <p className="mt-2 rounded-lg bg-black/30 px-2.5 py-2 text-xs leading-relaxed text-zinc-300">
                          <span className="font-semibold text-honey-200">Suggestion: </span>
                          {finding.suggestion}
                        </p>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
