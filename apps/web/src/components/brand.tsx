import { Hexagon } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/cn";

export function Logo({ className }: { className?: string }) {
  return (
    <span className="relative inline-flex size-9 shrink-0 items-center justify-center">
      <Hexagon
        className="size-9 fill-honey-400/15 text-honey-400"
        strokeWidth={1.6}
        aria-hidden="true"
      />
      <span className="absolute font-mono text-sm font-bold text-honey-300">&lt;/&gt;</span>
    </span>
  );
}

export function Brand({
  href = "/",
  className,
  compact = false,
}: {
  href?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none",
        className,
      )}
      aria-label="CodeHive home"
    >
      <Logo />
      {!compact ? (
        <span className="text-[17px] font-semibold tracking-tight text-zinc-50">
          Code<span className="text-honey-400 transition group-hover:text-honey-300">Hive</span>
        </span>
      ) : null}
    </Link>
  );
}
