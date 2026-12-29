"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authApi, getErrorMessage } from "@/lib/api";
import { GITHUB_AUTH_ENABLED } from "@/lib/env";
import { sanitizeNextPath } from "@/lib/format";

import { useAuth } from "../auth-provider";
import { GithubIcon } from "../github-icon";
import { useToast } from "../toast-provider";
import { Button } from "../ui/button";
import { Input } from "../ui/fields";

function AuthAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-xl border border-red-400/25 bg-red-500/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed text-red-200"
    >
      {message}
    </p>
  );
}

export function GuestButton({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startGuest = async () => {
    setLoading(true);
    setError(null);
    try {
      await authApi.signInAnonymous();
      await refresh();
      router.replace(sanitizeNextPath(nextPath));
      router.refresh();
    } catch (err) {
      const message = getErrorMessage(err);
      setError(message);
      toast({ title: "Guest sign-in failed", description: message, variant: "error" });
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <AuthAlert message={error} />
      <Button variant="secondary" className="w-full" onClick={startGuest} loading={loading}>
        <UserRound className="size-4" aria-hidden="true" />
        Continue as guest
      </Button>
      <p className="text-center text-[11px] leading-relaxed text-zinc-600">
        Instant demo session. Create an account later to keep your rooms.
      </p>
    </div>
  );
}

export function GithubButton({ nextPath }: { nextPath: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!GITHUB_AUTH_ENABLED) return null;

  const start = async () => {
    setLoading(true);
    setError(null);
    try {
      const target = sanitizeNextPath(nextPath);
      const callbackURL = `${window.location.origin}${target}`;
      const url = await authApi.startGithubSignIn(callbackURL);
      window.location.href = url;
    } catch (err) {
      setError(getErrorMessage(err));
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <AuthAlert message={error} />
      <Button variant="secondary" className="w-full" onClick={start} loading={loading}>
        <GithubIcon className="size-4" />
        Continue with GitHub
      </Button>
    </div>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-white/[0.08]" />
      <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-600">or</span>
      <span className="h-px flex-1 bg-white/[0.08]" />
    </div>
  );
}

export function LoginForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await authApi.signInEmail(email.trim(), password);
      await refresh();
      router.replace(sanitizeNextPath(nextPath));
      router.refresh();
    } catch (err) {
      setError(getErrorMessage(err));
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <AuthAlert message={error} />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Your password"
        />
        <Button type="submit" className="w-full" loading={loading} size="lg">
          Sign in
        </Button>
      </form>
      <Divider />
      <GithubButton nextPath={nextPath} />
      <GuestButton nextPath={nextPath} />
    </div>
  );
}

export function RegisterForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setLoading(true);
    try {
      await authApi.signUpEmail(name.trim(), email.trim(), password);
      await refresh();
      router.replace(sanitizeNextPath(nextPath));
      router.refresh();
    } catch (err) {
      setError(getErrorMessage(err));
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <AuthAlert message={error} />
        <Input
          label="Name"
          autoComplete="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ada Lovelace"
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />
        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          hint="8+ characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Create a password"
        />
        <Button type="submit" className="w-full" loading={loading} size="lg">
          Create account
        </Button>
      </form>
      <Divider />
      <GithubButton nextPath={nextPath} />
      <GuestButton nextPath={nextPath} />
    </div>
  );
}

export function AuthSwitchFooter({
  question,
  linkLabel,
  href,
}: {
  question: string;
  linkLabel: string;
  href: string;
}) {
  return (
    <p className="text-center text-sm text-zinc-500">
      {question}{" "}
      <Link
        href={href}
        className="font-medium text-honey-300 underline-offset-4 transition hover:text-honey-200 hover:underline"
      >
        {linkLabel}
      </Link>
    </p>
  );
}
