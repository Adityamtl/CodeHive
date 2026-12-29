"use client";

import { HocuspocusProvider, WebSocketStatus } from "@hocuspocus/provider";
import Editor, { loader, type BeforeMount, type OnMount } from "@monaco-editor/react";
import { AlertTriangle, Loader2 } from "lucide-react";
import * as monaco from "monaco-editor";
import type { editor as MonacoEditorNS } from "monaco-editor";
import { useCallback, useEffect, useRef, useState } from "react";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { MonacoBinding } from "y-monaco";

import { roomsApi } from "@/lib/api";
import { COLLAB_URL } from "@/lib/env";
import { colorForUser } from "@/lib/format";
import { STARTER_TEMPLATES } from "@/lib/languages";
import type { AuthUser, LanguageId } from "@/lib/types";

export type CollabSyncState = "connecting" | "synced" | "disconnected" | "error" | "readonly";

export interface CodeEditorHandle {
  getValue: () => string;
  revealLine: (line: number) => void;
}

interface CodeEditorProps {
  roomId: string;
  language: LanguageId;
  readOnly: boolean;
  isOwner: boolean;
  currentUser: AuthUser;
  onSyncChange?: (state: CollabSyncState) => void;
  onEditorReady?: (handle: CodeEditorHandle | null) => void;
}

// Hand the bundled Monaco instance to @monaco-editor/react's loader so the
// editor and y-monaco share exactly one Monaco copy (no AMD/CDN fetch, works
// offline and in self-hosted deployments).
if (typeof window !== "undefined") {
  loader.config({ monaco });
}

const THEME_NAME = "codehive-dark";

export function CodeEditor({
  roomId,
  language,
  readOnly,
  isOwner,
  currentUser,
  onSyncChange,
  onEditorReady,
}: CodeEditorProps) {
  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const bindingRef = useRef<MonacoBinding | null>(null);
  const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof import("monaco-editor") | null>(null);
  const seededRef = useRef(false);
  const syncCallbackRef = useRef(onSyncChange);
  const readyCallbackRef = useRef(onEditorReady);
  const isOwnerRef = useRef(isOwner);
  const languageRef = useRef(language);
  const [authError, setAuthError] = useState<string | null>(null);

  syncCallbackRef.current = onSyncChange;
  readyCallbackRef.current = onEditorReady;
  isOwnerRef.current = isOwner;
  languageRef.current = language;

  const publishSync = useCallback((state: CollabSyncState) => {
    syncCallbackRef.current?.(state);
  }, []);

  const publishHandle = useCallback(() => {
    readyCallbackRef.current?.({
      getValue: () => editorRef.current?.getValue() ?? "",
      revealLine: (line: number) => {
        const editor = editorRef.current;
        if (!editor) return;
        const model = editor.getModel();
        const safeLine = Math.max(1, Math.min(line, model?.getLineCount() ?? line));
        editor.revealLineInCenter(safeLine, 0);
        editor.setPosition({ lineNumber: safeLine, column: 1 });
        editor.focus();
        editor.createDecorationsCollection([
          {
            range: {
              startLineNumber: safeLine,
              startColumn: 1,
              endLineNumber: safeLine,
              endColumn: 1,
            },
            options: { isWholeLine: true, className: "bg-honey-400/15" },
          },
        ]);
      },
    });
  }, []);

  const beforeMount: BeforeMount = useCallback((monaco) => {
    monaco.editor.defineTheme(THEME_NAME, {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "", foreground: "e4e4e7" },
        { token: "comment", foreground: "71717a", fontStyle: "italic" },
        { token: "keyword", foreground: "fbbf24" },
        { token: "string", foreground: "86efac" },
        { token: "number", foreground: "f0abfc" },
      ],
      colors: {
        "editor.background": "#0b0b0f",
        "editor.lineHighlightBackground": "#ffffff08",
        "editorLineNumber.foreground": "#52525b",
        "editorLineNumber.activeForeground": "#fbbf24",
        "editorCursor.foreground": "#fbbf24",
        "editor.selectionBackground": "#f59e0b33",
        "editorIndentGuide.background1": "#ffffff0a",
        "editorIndentGuide.activeBackground1": "#ffffff1f",
        "minimap.background": "#0b0b0f",
        "scrollbarSlider.background": "#ffffff14",
        "scrollbarSlider.hoverBackground": "#ffffff26",
        "scrollbarSlider.activeBackground": "#ffffff33",
      },
    });
  }, []);

  useEffect(() => {
    publishSync("connecting");
    setAuthError(null);
    seededRef.current = false;

    const doc = new Y.Doc();
    docRef.current = doc;
    const yText = doc.getText("content");
    const awareness = new Awareness(doc);

    let disposed = false;
    let seedTimer: number | null = null;

    const maybeSeed = () => {
      if (disposed || seededRef.current || !isOwnerRef.current) return;
      if (yText.length > 0) {
        seededRef.current = true;
        return;
      }
      const template = STARTER_TEMPLATES[languageRef.current];
      doc.transact(() => {
        if (yText.length === 0) yText.insert(0, template);
      }, "codehive-seed");
      seededRef.current = true;
    };

    const scheduleSeed = () => {
      if (seedTimer !== null) window.clearTimeout(seedTimer);
      seedTimer = window.setTimeout(() => {
        seedTimer = null;
        maybeSeed();
        // Re-check shortly after first sync, in case the persisted document
        // arrived a beat later than the synced event.
        if (!seededRef.current && isOwnerRef.current && yText.length === 0) {
          seedTimer = window.setTimeout(maybeSeed, 250);
        }
      }, 180);
    };

    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: roomId,
      document: doc,
      awareness,
      token: async () => {
        const ticket = await roomsApi.createCollabTicket(roomId);
        return ticket.ticket;
      },
      onStatus: ({ status }) => {
        if (disposed) return;
        if (status === WebSocketStatus.Connected) {
          setAuthError(null);
          publishSync("connecting");
        } else if (status === WebSocketStatus.Disconnected) {
          if (!authError) publishSync("disconnected");
        }
      },
      onSynced: ({ state }) => {
        if (disposed) return;
        if (state) {
          publishSync(readOnly ? "readonly" : "synced");
          scheduleSeed();
        }
      },
      onAuthenticated: ({ scope }) => {
        if (disposed) return;
        setAuthError(null);
        publishSync(scope === "readonly" ? "readonly" : "synced");
      },
      onAuthenticationFailed: ({ reason }) => {
        if (disposed) return;
        setAuthError(reason || "Collaboration sign-in failed. Refresh the page to rejoin.");
        publishSync("error");
      },
      onDisconnect: () => {
        if (!disposed) publishSync("disconnected");
      },
    });

    providerRef.current = provider;
    provider.setAwarenessField("user", {
      name: currentUser.name,
      color: colorForUser(currentUser.id),
    });
    provider.connect();

    return () => {
      disposed = true;
      if (seedTimer !== null) window.clearTimeout(seedTimer);
      bindingRef.current?.destroy();
      bindingRef.current = null;
      provider.disconnect();
      provider.destroy();
      providerRef.current = null;
      doc.destroy();
      docRef.current = null;
      readyCallbackRef.current?.(null);
    };
    // Parent remounts this component on room/role change via `key`, so the
    // collab session is intentionally created once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    providerRef.current?.setAwarenessField("user", {
      name: currentUser.name,
      color: colorForUser(currentUser.id),
    });
  }, [currentUser.id, currentUser.name]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
    if (readOnly) publishSync("readonly");
  }, [readOnly, publishSync]);

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (editor && monaco && model) {
      monaco.editor.setModelLanguage(model, language);
    }
  }, [language]);

  const handleMount: OnMount = useCallback(
    (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco as unknown as typeof import("monaco-editor");

      const doc = docRef.current;
      const provider = providerRef.current;
      if (doc && provider) {
        const yText = doc.getText("content");
        bindingRef.current?.destroy();
        bindingRef.current = new MonacoBinding(
          yText,
          editor.getModel()!,
          new Set([editor]),
          provider.awareness ?? undefined,
        );
      }

      publishHandle();
      editor.focus();
    },
    [publishHandle],
  );

  return (
    <div className="relative h-full min-h-0 w-full">
      <Editor
        height="100%"
        language={language}
        theme={THEME_NAME}
        beforeMount={beforeMount}
        onMount={handleMount}
        options={{
          readOnly,
          automaticLayout: true,
          fontSize: 13.5,
          lineHeight: 1.65,
          fontFamily:
            '"JetBrains Mono", "Cascadia Code", "Fira Code", Consolas, "Liberation Mono", monospace',
          minimap: { enabled: true, scale: 1, maxColumn: 80 },
          scrollBeyondLastLine: false,
          padding: { top: 16, bottom: 24 },
          renderLineHighlight: "all",
          occurrencesHighlight: "off",
          selectionHighlight: true,
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
          smoothScrolling: true,
          cursorSmoothCaretAnimation: "on",
          tabSize: 2,
          insertSpaces: true,
          wordWrap: "off",
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
        }}
        loading={
          <div className="flex h-full items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 className="size-4 animate-spin text-honey-400" aria-hidden="true" />
            Loading editor…
          </div>
        }
      />
      {authError ? (
        <div
          role="alert"
          className="absolute inset-x-3 top-3 z-10 flex items-start gap-2.5 rounded-xl border border-red-400/30 bg-red-950/90 px-3.5 py-2.5 text-[13px] text-red-200 shadow-xl backdrop-blur"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Live editing disconnected ({authError}). Refresh the page to reconnect — your saved code
            is safe.
          </span>
        </div>
      ) : null}
    </div>
  );
}
