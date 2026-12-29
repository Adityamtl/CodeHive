import { ChevronDown, Loader2 } from "lucide-react";
import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

import { cn } from "@/lib/cn";

const CONTROL_CLASSES =
  "w-full rounded-xl border border-white/10 bg-ink-925/80 text-sm text-zinc-100 placeholder:text-zinc-600 transition focus:border-honey-400/60 focus:outline-none focus:ring-2 focus:ring-honey-400/15 disabled:cursor-not-allowed disabled:opacity-60";

function FieldShell({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label || hint ? (
        <div className="flex items-baseline justify-between gap-3">
          {label ? (
            <label htmlFor={id} className="text-xs font-medium text-zinc-300">
              {label}
            </label>
          ) : (
            <span />
          )}
          {hint ? <span className="text-[11px] text-zinc-500">{hint}</span> : null}
        </div>
      ) : null}
      {children}
      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface FieldExtras {
  label?: string;
  hint?: string;
  error?: string;
  wrapperClassName?: string;
}

export function Input({
  label,
  hint,
  error,
  wrapperClassName,
  id,
  className,
  ...props
}: FieldExtras & InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        className={cn(CONTROL_CLASSES, "h-10 px-3.5", error && "border-red-400/50", className)}
        {...props}
      />
    </FieldShell>
  );
}

export function Textarea({
  label,
  hint,
  error,
  wrapperClassName,
  id,
  className,
  ...props
}: FieldExtras & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <textarea
        id={fieldId}
        aria-invalid={error ? true : undefined}
        className={cn(
          CONTROL_CLASSES,
          "scrollbar-thin min-h-24 resize-y px-3.5 py-2.5 leading-relaxed",
          error && "border-red-400/50",
          className,
        )}
        {...props}
      />
    </FieldShell>
  );
}

export function Select({
  label,
  hint,
  error,
  wrapperClassName,
  id,
  className,
  children,
  ...props
}: FieldExtras & SelectHTMLAttributes<HTMLSelectElement>) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={wrapperClassName}>
      <div className="relative">
        <select
          id={fieldId}
          aria-invalid={error ? true : undefined}
          className={cn(
            CONTROL_CLASSES,
            "h-10 appearance-none pl-3.5 pr-9",
            error && "border-red-400/50",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500"
          aria-hidden="true"
        />
      </div>
    </FieldShell>
  );
}

export function InlineSpinner({ className }: { className?: string }) {
  return (
    <Loader2 className={cn("size-4 animate-spin text-honey-300", className)} aria-hidden="true" />
  );
}

export function PageLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-950">
      <div className="flex flex-col items-center gap-3 text-sm text-zinc-400">
        <Loader2 className="size-6 animate-spin text-honey-400" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  );
}
