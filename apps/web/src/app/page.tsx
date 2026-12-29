"use client";

import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Lock,
  MessagesSquare,
  Play,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { useAuth } from "@/components/auth-provider";
import { Brand } from "@/components/brand";
import { GithubIcon } from "@/components/github-icon";
import { cn } from "@/lib/cn";
import { LANGUAGE_CHOICES } from "@/lib/languages";

/*
 * Landing page in the original CodeHive visual language: deep navy `#000814`,
 * mono headings, the purple→red→orange gradient wordmark, skewed animated
 * grid, yellow "rich" CTAs with the sliding-arrow hover, and alternating
 * code sections. The screenshots of the old app are replaced with live
 * mockups of the v2 workspace.
 */

const NAVY = "bg-navy";

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}

/** Legacy yellow CTA: white panel with an arrow slides in on hover. */
function HomeBtn({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group relative inline-flex items-center justify-center overflow-hidden rounded-md border-[3px] border-rich bg-rich px-6 py-2 font-mono font-semibold text-black shadow-md transition-colors duration-300",
        className,
      )}
    >
      <span className="absolute inset-0 flex -translate-x-full items-center justify-center bg-white transition-transform duration-300 ease-out group-hover:translate-x-0">
        <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden="true" />
      </span>
      <span className="absolute flex items-center justify-center transition-all duration-300 group-hover:translate-x-full">
        {children}
      </span>
      <span className="invisible relative">{children}</span>
    </Link>
  );
}

/** Legacy pill button: a yellow circle expands from the centre on hover. */
function JoinNowPill({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="relative flex items-center justify-center overflow-hidden rounded-full bg-white px-6 py-2 font-mono font-semibold text-black transition-all before:absolute before:size-0 before:rounded-full before:bg-rich before:duration-500 before:ease-out before:hover:size-56 hover:before:size-56"
    >
      <span className="relative z-10">{children}</span>
    </Link>
  );
}

function GradientWord({ children }: { children: ReactNode }) {
  return (
    <span className="bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#FCB045] bg-clip-text font-bold text-transparent">
      {children}
    </span>
  );
}

function GridBackdrop({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "bg-grid pointer-events-none absolute inset-x-0 inset-y-[-30%] h-[200%] skew-y-12 opacity-70 [mask-image:radial-gradient(600px_circle_at_center,white,transparent)]",
        className,
      )}
    />
  );
}

function WindowChrome({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-2.5 font-mono text-[11px] text-zinc-500">
      <span className="size-2.5 rounded-full bg-red-400/80" aria-hidden="true" />
      <span className="size-2.5 rounded-full bg-rich/80" aria-hidden="true" />
      <span className="size-2.5 rounded-full bg-emerald-400/80" aria-hidden="true" />
      <span className="ml-2 text-zinc-300">{title}</span>
      {right ? <span className="ml-auto inline-flex items-center gap-1.5">{right}</span> : null}
    </div>
  );
}

const JS_CODE = `function pairSum(nums, target) {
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

const PY_CODE = `def pair_sum(nums: list[int], target: int) -> list[int]:
    seen: dict[int, int] = {}
    for index, value in enumerate(nums):
        complement = target - value
        if complement in seen:
            return [seen[complement], index]
        seen[value] = index
    return []


print(pair_sum([2, 7, 11, 15], 9))  # → [0, 1]`;

function EditorMock({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "glass-panel overflow-hidden rounded-2xl shadow-2xl shadow-black/60",
        className,
      )}
    >
      <WindowChrome
        title="pair-sum.js"
        right={
          <>
            <Users className="size-3" aria-hidden="true" />2 editors online
          </>
        }
      />
      <pre className="scrollbar-thin overflow-x-auto p-4 font-mono text-[12px] leading-relaxed text-zinc-300 sm:p-5 sm:text-[13px]">
        {JS_CODE}
      </pre>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.07] bg-black/30 px-4 py-2.5 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1.5 text-emerald-300">
          <span
            className="animate-pulse-dot size-1.5 rounded-full bg-emerald-400"
            aria-hidden="true"
          />
          Completed in 0.42 s
        </span>
        <span>stdout: [0, 1]</span>
        <span className="inline-flex items-center gap-1 text-rich">
          <Sparkles className="size-3" aria-hidden="true" />
          AI review: no issues found
        </span>
      </div>
    </div>
  );
}

function CodeBlock({ code, caption, tone }: { code: string; caption: string; tone: string }) {
  return (
    <div className="glass-panel overflow-hidden rounded-xl shadow-xl shadow-black/50">
      <WindowChrome title={caption} />
      <pre
        className={cn(
          "scrollbar-thin overflow-x-auto p-4 font-mono text-[12px] leading-relaxed sm:p-5 sm:text-[13px]",
          tone,
        )}
      >
        {code}
      </pre>
    </div>
  );
}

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

export default function LandingPage() {
  const { user, isLoading } = useAuth();
  const signedIn = Boolean(user);
  const primaryHref = signedIn ? "/dashboard" : "/register";

  return (
    <div className={cn("relative min-h-dvh overflow-x-clip text-zinc-100", NAVY)}>
      {/* ── Navbar (legacy) ─────────────────────────────────────────────── */}
      <header className="relative z-20 flex h-16 items-center justify-between border-b border-slate-700/60 px-4 sm:px-12 lg:px-36">
        <Brand href="/" />
        <nav className="flex items-center gap-4 font-mono lg:gap-8" aria-label="Sections">
          <button
            type="button"
            onClick={() => scrollToId("home")}
            className="hidden cursor-pointer text-gray-400 transition hover:text-gray-200 md:block"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => scrollToId("features")}
            className="hidden cursor-pointer text-gray-400 transition hover:text-gray-200 md:block"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => scrollToId("about")}
            className="hidden cursor-pointer text-gray-400 transition hover:text-gray-200 md:block"
          >
            About
          </button>
          {isLoading ? (
            <span className="text-xs text-gray-500">Loading…</span>
          ) : signedIn ? (
            <>
              <span className="hidden max-w-[180px] truncate text-sm text-gray-400 lg:inline">
                {user?.name}
              </span>
              <JoinNowPill href="/dashboard">Dashboard</JoinNowPill>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden text-gray-400 transition hover:text-gray-200 sm:block"
              >
                Sign in
              </Link>
              <JoinNowPill href="/register">Join Now</JoinNowPill>
            </>
          )}
        </nav>
      </header>

      <main className="relative z-10">
        {/* ── Hero (legacy split layout) ────────────────────────────────── */}
        <section id="home" className="relative overflow-hidden border-b border-slate-700/60">
          <GridBackdrop />
          <div className="relative mx-auto flex w-full max-w-7xl flex-col items-center gap-10 px-4 py-14 sm:px-12 md:flex-row md:justify-between md:py-20 lg:px-40">
            <div className="w-full md:w-3/5">
              <div className="flex w-full flex-col items-start gap-6 md:w-[92%]">
                <p className="inline-flex items-center gap-2 rounded-full border border-rich/30 bg-rich/[0.07] px-3 py-1 font-mono text-xs text-rich">
                  <span
                    className="animate-pulse-dot size-1.5 rounded-full bg-rich"
                    aria-hidden="true"
                  />
                  Real-time rooms · Sandboxed runs · AI review
                </p>
                <h1 className="font-mono text-4xl font-semibold leading-tight sm:text-5xl">
                  Welcome to <GradientWord>CodeHive</GradientWord>
                </h1>
                <p className="text-justify text-sm leading-relaxed text-gray-400 sm:text-base">
                  Our collaborative code editor platform, where students and teachers can come
                  together to create, compile and share their code in a dynamic, interactive
                  environment — now with live multiplayer editing, real sandboxed execution across
                  eight languages, AI-powered code review and room chat in one focused room.
                </p>
                <div className="flex flex-wrap items-center gap-4">
                  <HomeBtn href={primaryHref}>
                    {signedIn ? "Go to your rooms" : "Get Started"}
                  </HomeBtn>
                  <Link
                    href="/login"
                    className="font-mono text-sm text-gray-400 underline-offset-4 transition hover:text-gray-100 hover:underline"
                  >
                    or continue as guest →
                  </Link>
                </div>
                <p className="text-xs text-gray-600">
                  No credit card. Guest sessions start instantly — make an account to keep your
                  rooms.
                </p>
              </div>
            </div>

            <div className="animate-float-slow relative w-full max-w-[520px] md:w-2/5">
              <div
                className="absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-[#833AB4]/25 via-[#FD1D1D]/15 to-[#FCB045]/20 blur-2xl"
                aria-hidden="true"
              />
              <EditorMock className="relative" />
              <div className="absolute -bottom-4 -left-3 flex items-center gap-2 rounded-full border border-emerald-400/30 bg-black/70 px-3 py-1.5 font-mono text-[11px] text-emerald-300 shadow-lg backdrop-blur sm:-left-6">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Live · synced
              </div>
              <div className="absolute -right-3 -top-4 hidden items-center gap-2 rounded-full border border-rich/30 bg-black/70 px-3 py-1.5 font-mono text-[11px] text-rich shadow-lg backdrop-blur sm:flex">
                <Sparkles className="size-3.5" aria-hidden="true" />
                AI review passed
              </div>
            </div>
          </div>

          <ul
            className="relative mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-2 px-4 pb-10"
            aria-label="Supported languages"
          >
            {LANGUAGE_CHOICES.map((language) => (
              <li
                key={language.id}
                className="rounded-full border border-slate-700/80 bg-white/[0.03] px-3 py-1 font-mono text-[11px] text-gray-400"
              >
                {language.label}
              </li>
            ))}
          </ul>
        </section>

        {/* ── Alternating code sections (legacy) ────────────────────────── */}
        <section className="relative border-b border-slate-700/60">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-16 px-4 py-14 sm:px-12 md:py-20 lg:gap-20 lg:px-40">
            <div className="flex flex-col-reverse justify-between gap-8 lg:flex-row lg:items-center">
              <div className="w-full lg:w-[55%]">
                <CodeBlock
                  code={JS_CODE}
                  caption="pair-sum.js — JavaScript"
                  tone="text-yellow-100/90"
                />
              </div>
              <div className="flex flex-col gap-5 lg:w-[40%]">
                <h2 className="font-mono text-3xl font-semibold sm:text-5xl">Get Started</h2>
                <p className="text-justify text-sm leading-relaxed text-gray-400 sm:text-base">
                  Ready to revolutionize the way you learn and teach coding? Create a room, pick a
                  language from JavaScript to Rust, and run the starter exercise instantly — no
                  setup, no tabs, no screenshots of code pasted into chat.
                </p>
                <div>
                  <HomeBtn href={primaryHref}>Join Now</HomeBtn>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
              <div className="flex flex-col gap-5 lg:w-[40%]">
                <h2 className="font-mono text-3xl font-semibold sm:text-5xl">Try It Now</h2>
                <p className="text-justify text-sm leading-relaxed text-gray-400 sm:text-base">
                  Experience collaborative coding with CodeHive. Share an invite link, watch your
                  partner’s cursor move live, run code in the sandbox together, then ask the AI
                  reviewer to stress-test the result — line by line.
                </p>
                <div>
                  <HomeBtn href={primaryHref}>Try for free</HomeBtn>
                </div>
              </div>
              <div className="w-full lg:w-[55%]">
                <CodeBlock code={PY_CODE} caption="pair-sum.py — Python" tone="text-blue-100/90" />
              </div>
            </div>
          </div>
        </section>

        {/* ── Features (legacy) ─────────────────────────────────────────── */}
        <section id="features" className="relative overflow-hidden border-b border-slate-700/60">
          <GridBackdrop className="[mask-image:radial-gradient(1000px_circle_at_center,white,transparent)]" />
          <div className="relative mx-auto w-full max-w-7xl px-4 py-14 sm:px-12 md:py-20 lg:px-40">
            <div className="mb-10 flex flex-col items-center gap-4 text-center">
              <h2 className="font-mono text-3xl font-semibold sm:text-5xl">Features Overview</h2>
              <p className="max-w-3xl text-justify text-sm leading-relaxed text-gray-400 sm:text-base">
                CodeHive offers real-time collaborative coding, allowing multiple users to write and
                edit code together seamlessly. Compile code directly in the editor, track changes,
                and chat with team members for enhanced collaboration, all in one platform designed
                for efficient teamwork and productivity.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {FEATURES.map((feature) => (
                <article
                  key={feature.title}
                  className="group rounded-2xl border border-slate-700/70 bg-white/[0.02] p-6 transition hover:border-rich/30 hover:bg-white/[0.04]"
                >
                  <span className="flex size-10 items-center justify-center rounded-xl bg-rich/10 ring-1 ring-rich/30 transition group-hover:bg-rich/15">
                    <feature.icon className="size-5 text-rich" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-mono text-base font-semibold text-zinc-50">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-400">{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ── About (legacy) ────────────────────────────────────────────── */}
        <section id="about" className="relative">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-14 sm:px-12 md:py-20 lg:px-40">
            <div className="flex flex-col items-center gap-4 text-center">
              <h2 className="font-mono text-3xl font-semibold sm:text-5xl">About CodeHive</h2>
              <p className="max-w-3xl text-justify text-sm leading-relaxed text-gray-400 sm:text-base">
                At CodeHive, we believe in fostering a vibrant community of passionate learners,
                developers, and educators committed to pushing the boundaries of innovation. Our
                platform is designed to inspire creativity, encourage collaboration, and empower
                users to tackle complex challenges. Together, we’re building a space where knowledge
                is shared, ideas flourish, and breakthroughs in the world of coding are made
                possible.
              </p>
            </div>

            <div className="relative mx-auto w-full max-w-[820px]">
              <div className="animate-border-beam rounded-xl shadow-[10px_-5px_50px_-5px] shadow-[#118AB2]/40">
                <EditorMock />
              </div>
            </div>

            <ol className="mx-auto mt-6 grid w-full max-w-5xl gap-4 md:grid-cols-3">
              {[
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
              ].map((step, index) => (
                <li
                  key={step.title}
                  className="rounded-2xl border border-slate-700/70 bg-white/[0.02] p-6"
                >
                  <span className="font-mono text-sm font-bold text-rich">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-3 font-mono text-base font-semibold text-zinc-50">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-400">{step.text}</p>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex justify-center">
              <HomeBtn href={primaryHref}>
                {signedIn ? "Open your rooms" : "Start coding free"}
              </HomeBtn>
            </div>
          </div>
        </section>
      </main>

      {/* ── Footer (legacy columns) ─────────────────────────────────────── */}
      <footer className="relative z-10 border-t border-slate-700/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-start justify-evenly gap-8 px-4 py-10 text-sm text-gray-500 sm:px-12 lg:px-40">
          <div className="flex min-w-44 flex-col items-center gap-2 text-center">
            <Brand href="/" />
            <span>©2026 CodeHive Inc.</span>
            <span>All rights reserved</span>
            <span className="mt-1 inline-flex items-center gap-1.5 text-xs">
              <Lock className="size-3" aria-hidden="true" />
              Membership checked on the server, everywhere.
            </span>
            <a
              href="https://github.com/Adityamtl/CodeHive"
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1.5 transition hover:text-gray-200"
            >
              <GithubIcon className="size-3.5" />
              GitHub
            </a>
          </div>

          <nav className="flex min-w-24 flex-col gap-2" aria-label="Company">
            <span className="font-semibold text-gray-400">Company</span>
            <button
              type="button"
              onClick={() => scrollToId("about")}
              className="text-left transition hover:text-gray-200"
            >
              About
            </button>
            <button
              type="button"
              onClick={() => scrollToId("features")}
              className="text-left transition hover:text-gray-200"
            >
              Features
            </button>
            <Link href={primaryHref} className="transition hover:text-gray-200">
              Get started
            </Link>
          </nav>

          <nav className="flex min-w-24 flex-col gap-2" aria-label="Resources">
            <span className="font-semibold text-gray-400">Resources</span>
            <button
              type="button"
              onClick={() => scrollToId("home")}
              className="text-left transition hover:text-gray-200"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => scrollToId("features")}
              className="text-left transition hover:text-gray-200"
            >
              Features overview
            </button>
            <Link href="/login" className="transition hover:text-gray-200">
              Sign in
            </Link>
          </nav>

          <nav className="flex min-w-24 flex-col gap-2" aria-label="Support">
            <span className="font-semibold text-gray-400">Support</span>
            <span>Help center</span>
            <span>Feedback</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              All systems live
            </span>
          </nav>
        </div>
      </footer>
    </div>
  );
}
