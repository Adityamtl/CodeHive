"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { colorForUser, initialsFor } from "@/lib/format";

const SIZE_CLASSES = {
  xs: "size-6 text-[10px]",
  sm: "size-7 text-[11px]",
  md: "size-9 text-xs",
  lg: "size-11 text-sm",
  xl: "size-14 text-base",
} as const;

const IMAGE_SIZE_CLASSES = {
  xs: "size-6",
  sm: "size-7",
  md: "size-9",
  lg: "size-11",
  xl: "size-14",
} as const;

export type AvatarSize = keyof typeof SIZE_CLASSES;

export function Avatar({
  name,
  image,
  seed,
  size = "md",
  className,
}: {
  name: string;
  image?: string | null;
  seed?: string;
  size?: AvatarSize;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const imageSrc = image && !failed ? image : null;

  useEffect(() => {
    setFailed(false);
  }, [image]);

  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={name}
        title={name}
        onError={() => setFailed(true)}
        className={cn(
          "shrink-0 rounded-full bg-ink-800 object-cover ring-2 ring-ink-950/80",
          IMAGE_SIZE_CLASSES[size],
          className,
        )}
      />
    );
  }

  const color = colorForUser(seed ?? name);

  return (
    <span
      title={name}
      aria-label={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase tracking-tight text-ink-950 ring-2 ring-ink-950/80",
        SIZE_CLASSES[size],
        className,
      )}
      style={{ backgroundColor: color }}
    >
      {initialsFor(name)}
    </span>
  );
}
