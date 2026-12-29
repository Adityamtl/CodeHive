import { ArrowLeft, Code2, MessagesSquare, Play, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Brand } from "../brand";

const HIGHLIGHTS = [
  {
    icon: Code2,
    title: "Live multiplayer editor",
    text: "Monaco + Yjs sync with remote cursors and presence.",
  },
  {
    icon: Play,
    title: "Run real code",
    text: "Eight languages execute in a sandboxed Piston runner.",
  },
  {
    icon: Sparkles,
    title: "AI code review",
    text: "Line-level findings with a one-click jump to the issue.",
  },
  {
    icon: MessagesSquare,
    title: "Room chat & roles",
    text: "Owners, editors and viewers — enforced on the server.",
  },
] as const;

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="bg-honey-glow relative flex min-h-dvh flex-col bg-ink-950 lg:grid lg:grid-cols-[1.05fr_1fr]">
      <div
        className="bg-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_75%)]"
        aria-hidden="true"
      />

      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-white/[0.06] p-10 lg:flex xl:p-14">
        <Brand href="/" />
        <div>
          <h2 className="max-w-md text-4xl font-semibold leading-[1.12] tracking-tight text-zinc-50">
            Build together,
            <br />
            <span className="text-gradient-honey">run it for real.</span>
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-zinc-400">
            One room for the editor, the execution sandbox, AI review and the conversation around
            your code — no tabs, no screenshots of code in chat.
          </p>
          <ul className="mt-10 grid max-w-lg gap-5">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-honey-400/10 ring-1 ring-honey-400/25">
                  <item.icon className="size-4 text-honey-300" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-medium text-zinc-100">{item.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-zinc-500">
                    {item.text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="inline-flex items-center gap-2 text-xs text-zinc-600">
          <Users className="size-3.5" aria-hidden="true" />
          Guest sessions work instantly — rooms stay yours until you sign out.
        </p>
      </aside>

      <main className="relative flex flex-1 flex-col px-4 py-6 sm:px-8 lg:items-center lg:justify-center lg:py-10">
        <div className="mb-6 flex items-center justify-between lg:hidden">
          <Brand href="/" />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-zinc-100"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Home
          </Link>
        </div>

        <div className="animate-fade-up mx-auto w-full max-w-md lg:mx-0">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">{title}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{subtitle}</p>
          <div className="mt-6">{children}</div>
          <div className="mt-6">{footer}</div>
        </div>
      </main>
    </div>
  );
}
