"use client";

import { AlertCircle, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { formatClockTime } from "@/lib/format";
import type { ChatMessage } from "@/lib/types";

import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";

export function ChatPanel({
  messages,
  currentUserId,
  connectionLabel,
  historyError,
  isHistoryLoading,
  onSend,
}: {
  messages: ChatMessage[];
  currentUserId: string;
  connectionLabel: string;
  historyError: string | null;
  isHistoryLoading: boolean;
  onSend: (body: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastMessageId, messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    setSendError(null);
    try {
      await onSend(body);
      setDraft("");
      inputRef.current?.focus();
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Could not send the message.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-2.5">
        <h3 className="text-sm font-semibold text-zinc-100">Room chat</h3>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
          <span
            className={`size-1.5 rounded-full ${
              connectionLabel === "Live"
                ? "animate-pulse-dot bg-emerald-400"
                : connectionLabel === "Reconnecting…"
                  ? "bg-honey-400"
                  : "bg-zinc-500"
            }`}
            aria-hidden="true"
          />
          {connectionLabel}
        </span>
      </div>

      <div
        ref={scrollRef}
        className="scrollbar-thin min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3"
        aria-live="polite"
      >
        {historyError ? (
          <p className="inline-flex items-start gap-1.5 text-xs text-red-300">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {historyError}
          </p>
        ) : null}

        {isHistoryLoading && messages.length === 0 ? (
          <div className="space-y-2.5" aria-label="Loading chat history">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex gap-2.5">
                <div className="animate-shimmer size-8 shrink-0 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <div className="animate-shimmer h-3 w-24 rounded" />
                  <div className="animate-shimmer h-8 w-3/4 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 py-10 text-center">
            <div>
              <p className="text-sm font-medium text-zinc-300">No messages yet</p>
              <p className="mx-auto mt-1 max-w-[220px] text-xs leading-relaxed text-zinc-500">
                Say hello — messages stay in this room and everyone online sees them instantly.
              </p>
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const mine = message.author.id === currentUserId;
            return (
              <div key={message.id} className="flex gap-2.5">
                <Avatar
                  name={message.author.name}
                  image={message.author.image}
                  seed={message.author.id}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-xs font-semibold text-zinc-100">
                      {message.author.name}
                      {mine ? (
                        <span className="ml-1 text-[10px] font-normal text-zinc-500">(you)</span>
                      ) : null}
                    </span>
                    <time
                      dateTime={message.createdAt}
                      className="text-[10px] text-zinc-600"
                      title={new Date(message.createdAt).toLocaleString()}
                    >
                      {formatClockTime(message.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-300">
                    {message.body}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={submit} className="border-t border-white/[0.07] px-3 pb-3 pt-2.5">
        {sendError ? (
          <p role="alert" className="mb-2 text-xs text-red-300">
            {sendError}
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            maxLength={2000}
            placeholder="Message the room…"
            aria-label="Chat message"
            className="scrollbar-thin max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-white/10 bg-ink-925/80 px-3 py-2 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-honey-400/60 focus:outline-none focus:ring-2 focus:ring-honey-400/15"
          />
          <Button
            type="submit"
            size="icon"
            loading={sending}
            disabled={!draft.trim()}
            aria-label="Send message"
          >
            <SendHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </div>
        <p className="mt-1.5 text-right text-[10px] text-zinc-600">
          Enter to send · Shift+Enter for new line
        </p>
      </form>
    </div>
  );
}
