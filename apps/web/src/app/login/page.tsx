"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

import { useAuth } from "@/components/auth-provider";
import { AuthSwitchFooter, LoginForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { PageLoader } from "@/components/ui/fields";
import { sanitizeNextPath } from "@/lib/format";

function LoginInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, isLoading } = useAuth();

  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const nextQuery = nextPath !== "/dashboard" ? `?next=${encodeURIComponent(nextPath)}` : "";

  useEffect(() => {
    if (!isLoading && user) {
      router.replace(nextPath);
    }
  }, [isLoading, nextPath, router, user]);

  if (isLoading || user) {
    return <PageLoader label={user ? "Taking you to your room…" : "Checking your session…"} />;
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to pick up your rooms, runs and reviews right where you left them."
      footer={
        <AuthSwitchFooter
          question="New to CodeHive?"
          linkLabel="Create an account"
          href={`/register${nextQuery}`}
        />
      }
    >
      <LoginForm nextPath={nextPath} />
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading sign-in…" />}>
      <LoginInner />
    </Suspense>
  );
}
