"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

import { useAuth } from "@/components/auth-provider";
import { AuthSwitchFooter, RegisterForm } from "@/components/auth/auth-forms";
import { AuthShell } from "@/components/auth/auth-shell";
import { PageLoader } from "@/components/ui/fields";
import { sanitizeNextPath } from "@/lib/format";

function RegisterInner() {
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
      title="Create your account"
      subtitle="Your rooms, invite links and run history stay attached to this account."
      footer={
        <AuthSwitchFooter
          question="Already have an account?"
          linkLabel="Sign in"
          href={`/login${nextQuery}`}
        />
      }
    >
      <RegisterForm nextPath={nextPath} />
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<PageLoader label="Loading registration…" />}>
      <RegisterInner />
    </Suspense>
  );
}
