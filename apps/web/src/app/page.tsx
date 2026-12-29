"use client";

import { ArrowRight, Code2, Lock, MessagesSquare, Play, Sparkles, Users } from "lucide-react";
import Link from "next/link";

import { useAuth } from "@/components/auth-provider";
import { Brand } from "@/components/brand";
import { GithubIcon } from "@/components/github-icon";
import { buttonClass } from "@/components/ui/button";
import { LANGUAGE_CHOICES } from "@/lib/languages";

const FEATURES = [
  {
    icon: Code2,
    title: "Multiplayer Monaco editor",
    text: "Yjs-powered live sync through Hocuspocus. Remote cursors, selections and presence — with short-lived tickets rechecked against membership on every connect.",
  },
  {
    icon: Play,
    title: "Real execution, queued",
    text: "Runs go through BullMQ to a worker and execute on self-hosted Piston. QUEUED → RUNNING → COMPLETED, with stdout, stderr, compile output and exit codes.",
  },
  {
    icon: Sparkles,
    title: "AI review with caching",
    text: "Groq-backed reviews return severity-tagged findings you can jump to by line. Identical code in a room reuses the cached review instead of re-billing the model.",
  },
  {
    icon: MessagesSquare,
    title: "Chat, presence and roles",
    text: "Room chat over Socket.IO with membership-checked history, live presence, and OWNER / EDITOR / VIEWER roles enforced server-side everywhere.",
  },
] as const;

const STEPS = [
  {
    title: "Create a room",
    text: "Pick a language — JavaScript to Rust — and get a starter exercise you can run instantly.",
  },
  {
    title: "Invite your pair",
    text: "Share the link. They join as editors; viewers get a strictly read-only session.",
  },
  {
    title: "Code, run, review",
    text: "Edit together, run against the sandbox, then ask the AI reviewer to stress-test the result.",
  },
] as const;

const DEMO_CODE = `function pairSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const complement = target - nums[i];
    if (seen.has(complement)) {
      return [seen.get(complement), i];
    }
    seen.set(nums[i], i);
  }
  return [];
}

pairSum([2, 7, 11, 15], 9); // → [0, 1]`;

export default function LandingPage() {
  const { user, isLoading } = useAuth();
  const signedIn = Boolean(user);

  return (
    <div className="bg-honey-glow relative min-h-dvh overflow-hidden bg-ink-950">
      <div
        className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]"
        aria-hidden="true"
      />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Brand />
        <nav className="flex items-center gap-2 sm:gap-3" aria-label="Account">
          {isLoading ? (
            <span className="text-xs text-zinc-500">Loading…</span>
          ) : signedIn ? (
            <>
              <span className="hidden max-w-[180px] truncate text-sm text-zinc-400 md:inline">
                {user?.name}
              </span>
              <Link href="/dashboard" className={buttonClass({ size: "sm" })}>
                Open dashboard
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </>
          ) : (
            <>
              <Link href="/login" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Sign in
              </Link>
              <Link href="/register" className={buttonClass({ size: "sm" })}>
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="relative z-10">
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 text-center sm:px-6 sm:pt-16">
          <p className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-honey-400/25 bg-honey-400/[0.07] px-3 py-1 text-xs font-medium text-honey-200">
            <span
              className="animate-pulse-dot size-1.5 rounded-full bg-honey-400"
              aria-hidden="true"
            />
            Real-time rooms · Sandboxed runs · AI review
          </p>
          <h1 className="animate-fade-up mx-auto mt-5 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight text-zinc-50 [animation-delay:60ms] sm:text-6xl">
            Code together.
            <br />
            <span className="text-gradient-honey">Run it for real.</span>
          </h1>
          <p className="animate-fade-up mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400 [animation-delay:120ms] sm:text-lg">
            CodeHive is a collaborative coding workspace: a live multiplayer editor, real code
            execution across eight languages, AI review and room chat — in one focused room.
          </p>

          <div className="animate-fade-up mt-8 flex flex-col items-center justify-center gap-3 [animation-delay:180ms] sm:flex-row">
            <Link
              href={signedIn ? "/dashboard" : "/register"}
              className={buttonClass({ size: "lg", className: "shadow-honey" })}
            >
              {signedIn ? "Go to your rooms" : "Start coding free"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href={signedIn ? "/dashboard" : "/login"}
              className={buttonClass({ variant: "secondary", size: "lg" })}
            >
              <Users className="size-4" aria-hidden="true" />
              {signedIn ? "Your dashboard" : "Try the guest demo"}
            </Link>
          </div>
          <p className="mt-3 text-xs text-zinc-600">
            No credit card. Guest sessions start instantly — make an account to keep your rooms.
          </p>

          <div className="animate-fade-up mx-auto mt-12 max-w-3xl text-left [animation-delay:240ms]">
            <div className="glass-panel overflow-hidden rounded-2xl shadow-2xl shadow-black/60">
              <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                <span className="size-2.5 rounded-full bg-red-400/80" aria-hidden="true" />
                <span className="size-2.5 rounded-full bg-honey-400/80" aria-hidden="true" />
                <span className="size-2.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
                <span className="ml-2 text-zinc-300">pair-sum.js</span>
                <span className="ml-auto hidden items-center gap-1.5 sm:inline-flex">
                  <Users className="size-3" aria-hidden="true" />2 editors online
                </span>
              </div>
              <pre className="scrollbar-thin overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-zinc-300 sm:p-5 sm:text-[13px]">
                {DEMO_CODE}
              </pre>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.07] bg-black/30 px-4 py-2.5 text-[11px] text-zinc-500">
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  Completed in 0.42 s
                </span>
                <span>stdout: [0, 1]</span>
                <span className="inline-flex items-center gap-1 text-honey-300">
                  <Sparkles className="size-3" aria-hidden="true" />
                  AI review: no issues found
                </span>
              </div>
            </div>
          </div>

          <ul
            className="mx-auto mt-8 flex max-w-3xl flex-wrap items-center justify-center gap-2"
            aria-label="Supported languages"
          >
            {LANGUAGE_CHOICES.map((language) => (
              <li
                key={language.id}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[11px] text-zinc-400"
              >
                {language.label}
              </li>
            ))}
          </ul>
        </section>

        <section
          className="mx-auto max-w-6xl px-4 pb-16 sm:px-6"
          aria-labelledby="features-heading"
        >
          <h2
            id="features-heading"
            className="text-center text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl"
          >
            Everything a pair session needs
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <article
                key={feature.title}
                className="group rounded-2xl border border-white/[0.08] bg-ink-900/70 p-6 transition hover:border-honey-400/25 hover:bg-ink-850"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-honey-400/10 ring-1 ring-honey-400/25 transition group-hover:bg-honey-400/15">
                  <feature.icon className="size-5 text-honey-300" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-zinc-50">{feature.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{feature.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6" aria-labelledby="how-heading">
          <h2
            id="how-heading"
            className="text-center text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl"
          >
            From room to result in seconds
          </h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="rounded-2xl border border-white/[0.08] bg-ink-900/70 p-6"
              >
                <span className="font-mono text-sm font-bold text-honey-400">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-3 text-base font-semibold text-zinc-50">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl border border-honey-400/20 bg-gradient-to-b from-honey-400/[0.09] to-ink-900 px-6 py-12 text-center sm:px-12">
            <div
              className="bg-dots pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
              aria-hidden="true"
            />
            <div className="relative">
              <h2 className="mx-auto max-w-xl text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
                Open a room and ship the first run together
              </h2>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-zinc-400">
                Private by default, invite-only sharing, and viewers who can watch every keystroke
                without touching a line.
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={signedIn ? "/dashboard" : "/register"}
                  className={buttonClass({ size: "lg" })}
                >
                  Create your first room
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link href="/login" className={buttonClass({ variant: "secondary", size: "lg" })}>
                  Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs text-zinc-500 sm:flex-row sm:px-6">
          <Brand href="/" compact />
          <p className="inline-flex items-center gap-1.5">
            <Lock className="size-3" aria-hidden="true" />
            Membership is checked on the server for every room, run and review.
          </p>
          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 transition hover:text-zinc-200"
          >
            <GithubIcon className="size-3.5" />
            Open source
          </a>
        </div>
      </footer>
    </div>
  );
}
