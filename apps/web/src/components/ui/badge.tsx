import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export type BadgeVariant =
  "neutral" | "honey" | "green" | "red" | "sky" | "violet" | "rose" | "outline";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border-white/10 bg-white/[0.05] text-zinc-300",
  honey: "border-honey-400/25 bg-honey-400/10 text-honey-200",
  green: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
  red: "border-red-400/25 bg-red-400/10 text-red-300",
  sky: "border-sky-400/25 bg-sky-400/10 text-sky-300",
  violet: "border-violet-400/25 bg-violet-400/10 text-violet-300",
  rose: "border-rose-400/25 bg-rose-400/10 text-rose-300",
  outline: "border-white/15 bg-transparent text-zinc-400",
};

export function Badge({
  children,
  variant = "neutral",
  className,
  dot = false,
}: {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
