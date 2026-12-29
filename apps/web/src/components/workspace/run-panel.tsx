"use client";

import type { ExecutionDto } from "@codehive/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Clock3,
  FileWarning,
  Loader2,
  Play,
  TerminalSquare,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { executionsApi, getErrorMessage } from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import type { LanguageId } from "@/lib/types";

import { useToast } from "../toast-provider";
import { Badge, type BadgeVariant } from "../ui/badge";
import { Button } from "../ui/button";

const TERMINAL = new Set(["COMPLETED", "FAILED", "TIMED_OUT", "CANCELLED"]);

function statusBadge(status: ExecutionDto["status"]): { label: string; variant: BadgeVariant } {
  switch (status) {
    case "COMPLETED":
      return { label: "Completed", variant: "green" };
    case "FAILED":
      return { label: "Failed", variant: "red" };
    case "TIMED_OUT":
      return { label: "Timed out", variant: "rose" };
    case "CANCELLED":
      return { label: "Cancelled", variant: "neutral" };
    case "RUNNING":
      return { label: "Running", variant: "sky" };
    default:
      return { label: "Queued", variant: "honey" };
  }
}

function OutputBlock({
  title,
  value,
  tone,
}: {
  title: string;
  value: string | null;
  tone: "neutral" | "error" | "warn";
}) {
  if (!value) return null;
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        {title}
      </p>
      <pre
        className={`scrollbar-thin max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg border px-3 py-2.5 font-mono text-[12px] leading-relaxed ${
          tone === "error"
            ? "border-red-400/20 bg-red-500/[0.06] text-red-200"
            : tone === "warn"
              ? "border-honey-400/20 bg-honey-400/[0.05] text-honey-100"
              : "border-white/[0.07] bg-black/40 text-zinc-200"
        }`}
      >
        {value}
      </pre>
    </div>
  );
}

export function RunPanel({
  roomId,
  language,
  canRun,
  getCode,
}: {
  roomId: string;
  language: LanguageId;
  canRun: boolean;
  getCode: () => string;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [stdin, setStdin] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const getCodeRef = useRef(getCode);
  getCodeRef.current = getCode;

  const query = useQuery({
    queryKey: ["executions", roomId],
    queryFn: () => executionsApi.list(roomId),
    refetchInterval: (state) => {
      const data = state.state.data;
      return data?.some((item) => !TERMINAL.has(item.status)) ? 1000 : 8000;
    },
  });

  const executions = query.data ?? [];
  const selected = executions.find((item) => item.id === selectedId) ?? executions[0] ?? null;
  const isPending = selected ? !TERMINAL.has(selected.status) : false;

  useEffect(() => {
    if (selectedId && !executions.some((item) => item.id === selectedId)) {
      setSelectedId(executions[0]?.id ?? null);
    }
  }, [executions, selectedId]);

  // Keep the selected run's output at the top of the panel when it changes.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [selectedId]);

  const createMutation = useMutation({
    mutationFn: () => {
      const code = getCodeRef.current();
      if (!code.trim()) {
        throw new Error("Write some code before running it.");
      }
      return executionsApi.create(roomId, { language, code, stdin });
    },
    onSuccess: (execution) => {
      setSelectedId(execution.id);
      setShowCode(false);
      void queryClient.invalidateQueries({ queryKey: ["executions", roomId] });
      toast({
        title: "Run queued",
        description: "The worker is picking it up now.",
        variant: "info",
      });
    },
    onError: (error) => {
      toast({ title: "Could not run code", description: getErrorMessage(error), variant: "error" });
    },
  });

  const runNow = useCallback(() => {
    if (!canRun || createMutation.isPending) return;
    createMutation.mutate();
  }, [canRun, createMutation]);

  useEffect(() => {
    if (!canRun) return;
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        const target = event.target as HTMLElement | null;
        const inEditor = target?.closest(".monaco-editor, [data-code-editor]") != null;
        if (inEditor) {
          event.preventDefault();
          event.stopPropagation();
          runNow();
        }
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [canRun, runNow]);

  const badge = selected ? statusBadge(selected.status) : null;

  return (
    <section
      aria-label="Run code"
      className="flex min-h-0 flex-col border-t border-white/[0.07] bg-ink-900/70"
    >
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:px-4">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <TerminalSquare className="size-3.5 text-honey-400" aria-hidden="true" />
          Output
        </span>
        {badge ? (
          <Badge variant={badge.variant} dot={isPending}>
            {badge.label}
          </Badge>
        ) : null}
        {selected?.durationMs != null ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <Clock3 className="size-3" aria-hidden="true" />
            {formatDuration(selected.durationMs)}
          </span>
        ) : null}
        <span className="ml-auto hidden text-[11px] text-zinc-600 sm:inline">
          Ctrl<span aria-hidden="true">+</span>Enter to run
        </span>
        <Button
          size="sm"
          onClick={runNow}
          loading={createMutation.isPending}
          disabled={!canRun}
          title={canRun ? "Run the current code" : "Viewers cannot run code"}
        >
          <Play className="size-3.5 fill-current" aria-hidden="true" />
          Run
        </Button>
      </div>

      <div
        ref={scrollRef}
        className="scrollbar-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 sm:px-4 sm:pb-4"
      >
        {!canRun ? (
          <p className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-xs leading-relaxed text-zinc-400">
            You have view-only access in this room, so running code is disabled. Recent runs are
            still visible below.
          </p>
        ) : null}

        {query.isLoading ? (
          <div className="space-y-2" aria-label="Loading runs">
            <div className="animate-shimmer h-16 rounded-lg" />
            <div className="animate-shimmer h-10 rounded-lg" />
          </div>
        ) : query.isError ? (
          <div className="rounded-lg border border-red-400/20 bg-red-500/[0.06] px-3 py-2.5 text-xs text-red-200">
            Could not load recent runs.{" "}
            <button
              type="button"
              className="font-semibold underline underline-offset-2 hover:text-white"
              onClick={() => void query.refetch()}
            >
              Retry
            </button>
          </div>
        ) : executions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-xs leading-relaxed text-zinc-500">
            No runs yet. Press <span className="font-semibold text-zinc-300">Run</span> and the
            result will appear here.
          </div>
        ) : (
          <>
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-medium text-zinc-400">Recent run</span>
              <span className="relative block">
                <select
                  value={selected?.id ?? ""}
                  onChange={(event) => {
                    setSelectedId(event.target.value);
                    setShowCode(false);
                  }}
                  className="h-9 w-full appearance-none rounded-lg border border-white/10 bg-ink-925/80 pl-3 pr-9 text-xs text-zinc-200 focus:border-honey-400/60 focus:outline-none focus:ring-2 focus:ring-honey-400/15"
                >
                  {executions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {statusBadge(item.status).label} · {getLanguageRunLabel(item.language)} ·{" "}
                      {formatRelativeTime(item.createdAt)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500"
                  aria-hidden="true"
                />
              </span>
            </label>

            {selected ? (
              <div className="space-y-3">
                {isPending ? (
                  <p className="inline-flex items-center gap-2 text-xs text-sky-300">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    {selected.status === "QUEUED"
                      ? "Waiting for a worker…"
                      : "Running on the sandbox…"}
                  </p>
                ) : null}

                {selected.error ? (
                  <div className="flex items-start gap-2 rounded-lg border border-red-400/25 bg-red-500/[0.07] px-3 py-2.5 text-xs leading-relaxed text-red-200">
                    <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>{selected.error}</span>
                  </div>
                ) : null}

                <OutputBlock title="Stdout" value={selected.stdout} tone="neutral" />
                <OutputBlock title="Stderr" value={selected.stderr} tone="error" />
                <OutputBlock title="Compile output" value={selected.compileOutput} tone="warn" />

                {!selected.stdout && !selected.stderr && !selected.compileOutput && !isPending ? (
                  <p className="text-xs text-zinc-500">
                    {selected.status === "COMPLETED"
                      ? "The program finished with no output."
                      : "No output was captured for this run."}
                    {selected.exitCode != null ? ` Exit code ${selected.exitCode}.` : ""}
                  </p>
                ) : null}

                <div>
                  <button
                    type="button"
                    onClick={() => setShowCode((value) => !value)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 transition hover:text-honey-300"
                    aria-expanded={showCode}
                  >
                    <FileWarning className="size-3.5" aria-hidden="true" />
                    {showCode ? "Hide" : "View"} code snapshot
                    <ChevronDown
                      className={`size-3.5 transition-transform ${showCode ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                  {showCode ? (
                    <pre className="scrollbar-thin mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.07] bg-black/40 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                      {selected.code}
                    </pre>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        )}

        <div>
          <label
            htmlFor="run-stdin"
            className="mb-1.5 flex items-baseline justify-between text-[11px] font-medium text-zinc-400"
          >
            Stdin
            <span className="font-normal text-zinc-600">optional</span>
          </label>
          <textarea
            id="run-stdin"
            value={stdin}
            onChange={(event) => setStdin(event.target.value)}
            placeholder="Input passed to the program, one value per line…"
            rows={2}
            className="scrollbar-thin h-12 w-full resize-y rounded-lg border border-white/10 bg-ink-925/80 px-3 py-2 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-honey-400/60 focus:outline-none focus:ring-2 focus:ring-honey-400/15"
          />
        </div>
      </div>
    </section>
  );
}

function getLanguageRunLabel(language: string): string {
  return language;
}
