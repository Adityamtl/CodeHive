"use client";

import type { ChatMessage, PresenceUser, RealtimeError, RoomJoined } from "@codehive/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getErrorMessage, roomsApi } from "@/lib/api";
import { getSocket } from "@/lib/realtime";

export type RealtimeConnectionState = "connecting" | "joined" | "disconnected" | "error";

interface RoomJoinAck {
  ok: boolean;
  users?: PresenceUser[];
  error?: RealtimeError;
}

interface SendAck {
  ok: boolean;
  message?: ChatMessage;
  error?: RealtimeError;
}

function sortMessages(messages: ChatMessage[]): ChatMessage[] {
  return [...messages].sort((a, b) => {
    const byTime = a.createdAt.localeCompare(b.createdAt);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
}

function mergeMessages(history: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of history) byId.set(message.id, message);
  for (const message of live) byId.set(message.id, message);
  return sortMessages([...byId.values()]);
}

export function useRoomRealtime(roomId: string, enabled: boolean) {
  const [connection, setConnection] = useState<RealtimeConnectionState>("connecting");
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [liveMessages, setLiveMessages] = useState<ChatMessage[]>([]);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const joinedRef = useRef(false);

  const historyQuery = useQuery({
    queryKey: ["room-messages", roomId],
    queryFn: () => roomsApi.listMessages(roomId),
    enabled: enabled && roomId.length > 0,
    staleTime: 10_000,
  });

  const messages = useMemo(
    () => mergeMessages(historyQuery.data ?? [], liveMessages),
    [historyQuery.data, liveMessages],
  );

  useEffect(() => {
    if (!enabled || !roomId) return;

    const socket = getSocket();
    let disposed = false;
    joinedRef.current = false;

    const appendMessage = (message: ChatMessage) => {
      if (message.roomId !== roomId) return;
      setLiveMessages((current) =>
        current.some((item) => item.id === message.id) ? current : [...current, message],
      );
    };

    const handleJoined = (payload: RoomJoined) => {
      if (payload.roomId !== roomId) return;
      joinedRef.current = true;
      setConnection("joined");
      setPresence(payload.users);
    };

    const handlePresence = (payload: RoomJoined) => {
      if (payload.roomId !== roomId) return;
      setPresence(payload.users);
    };

    const handleError = (payload: RealtimeError) => {
      if (!disposed) setRealtimeError(payload.message);
    };

    const handleConnect = () => {
      setRealtimeError(null);
      setConnection("connecting");
      socket.emit("room:join", { roomId }, (ack: RoomJoinAck) => {
        if (disposed) return;
        if (ack.ok) {
          joinedRef.current = true;
          setConnection("joined");
          if (ack.users) setPresence(ack.users);
        } else {
          setConnection("error");
          setRealtimeError(ack.error?.message ?? "Could not join room chat.");
        }
      });
    };

    const handleDisconnect = () => {
      joinedRef.current = false;
      if (!disposed) setConnection("disconnected");
    };

    const handleConnectError = () => {
      if (!disposed) setConnection("disconnected");
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleConnectError);
    socket.on("room:joined", handleJoined);
    socket.on("presence:update", handlePresence);
    socket.on("message:created", appendMessage);
    socket.on("room:error", handleError);

    if (!socket.connected) socket.connect();
    else handleConnect();

    return () => {
      disposed = true;
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleConnectError);
      socket.off("room:joined", handleJoined);
      socket.off("presence:update", handlePresence);
      socket.off("message:created", appendMessage);
      socket.off("room:error", handleError);

      if (joinedRef.current || socket.connected) {
        socket.emit("room:leave", { roomId }, () => undefined);
      }
      joinedRef.current = false;
      socket.disconnect();
    };
  }, [enabled, roomId]);

  const sendMessage = useCallback(
    async (body: string): Promise<void> => {
      const trimmed = body.trim();
      if (!trimmed || !enabled) return;

      const socket = getSocket();
      if (!socket.connected) {
        throw new Error("Chat is reconnecting. Please try again in a moment.");
      }

      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error("Timed out sending the message. Please try again."));
        }, 8000);

        socket.emit("message:send", { roomId, body: trimmed }, (ack: SendAck) => {
          window.clearTimeout(timer);
          if (ack.ok) resolve();
          else reject(new Error(ack.error?.message ?? "Could not send the message."));
        });
      }).catch((error: unknown) => {
        throw new Error(getErrorMessage(error));
      });
    },
    [enabled, roomId],
  );

  return {
    connection,
    presence,
    messages,
    historyError: historyQuery.error ? getErrorMessage(historyQuery.error) : null,
    isHistoryLoading: historyQuery.isLoading,
    realtimeError,
    sendMessage,
    refetchHistory: () => void historyQuery.refetch(),
  };
}
