import type { LanguageId } from "@codehive/contracts";
import { z } from "zod";

export interface PistonRuntime {
  language: string;
  version: string;
  fileName: string;
}

/**
 * Piston runtime mapping for every language CodeHive exposes.
 *
 * File names follow each runtime package's own convention: the C, C++, Go,
 * Java and TypeScript packages append their source extension to the submitted
 * file name, so their names are passed without an extension. Rust is compiled
 * directly and therefore needs `main.rs`.
 */
export const PISTON_RUNTIMES: Record<LanguageId, PistonRuntime> = {
  javascript: { language: "javascript", version: "20.11.1", fileName: "main.js" },
  typescript: { language: "typescript", version: "5.0.3", fileName: "main" },
  python: { language: "python", version: "3.9.4", fileName: "main.py" },
  cpp: { language: "c++", version: "10.2.0", fileName: "main" },
  java: { language: "java", version: "15.0.2", fileName: "Main" },
  c: { language: "c", version: "10.2.0", fileName: "main" },
  go: { language: "go", version: "1.16.2", fileName: "main" },
  rust: { language: "rust", version: "1.68.2", fileName: "main.rs" },
};

export type PistonErrorKind = "unavailable" | "rejected" | "timeout" | "invalid_response";

export class PistonError extends Error {
  constructor(
    public readonly kind: PistonErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "PistonError";
  }

  get retryable(): boolean {
    return this.kind === "unavailable" || this.kind === "timeout";
  }
}

const pistonStageSchema = z.object({
  stdout: z.string().optional().default(""),
  stderr: z.string().optional().default(""),
  code: z.number().int().nullable().optional().default(null),
  output: z.string().optional(),
  message: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  wall_time: z.number().nullable().optional(),
});

const pistonResponseSchema = z.object({
  compile: pistonStageSchema.nullish(),
  run: pistonStageSchema.nullish(),
});

export type ExecutionOutcomeStatus = "COMPLETED" | "FAILED" | "TIMED_OUT";

export interface NormalizedExecutionResult {
  status: ExecutionOutcomeStatus;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  exitCode: number | null;
  durationMs: number | null;
  error: string | null;
}

export interface PistonExecuteRequest {
  language: LanguageId;
  code: string;
  stdin: string;
}

export interface PistonExecutor {
  execute(request: PistonExecuteRequest): Promise<NormalizedExecutionResult>;
}

export interface PistonClientOptions {
  baseUrl?: string;
  requestTimeoutMs?: number;
  runTimeoutMs?: number;
  compileTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function roundMs(value: number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  return Math.round(value);
}

function nonEmpty(value: string | null | undefined): string | null {
  return value && value.length > 0 ? value : null;
}

/**
 * Converts a raw Piston execute response into the execution outcome semantics
 * CodeHive exposes:
 * - `COMPLETED` means the program ran, even when it exited with a non-zero code.
 * - `FAILED` means compilation failed (or the request itself could not run).
 * - `TIMED_OUT` means Piston reported the run hit its wall-clock limit.
 */
export function normalizePistonResult(payload: unknown): NormalizedExecutionResult {
  const parsed = pistonResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new PistonError("invalid_response", "Piston returned an unexpected response shape");
  }

  const compile = parsed.data.compile ?? null;
  const run = parsed.data.run ?? null;

  if (compile && (compile.code ?? 0) !== 0) {
    const compileOutput =
      compile.output || compile.stderr || compile.stdout || compile.message || "Compilation failed";

    return {
      status: "FAILED",
      stdout: null,
      stderr: null,
      compileOutput,
      exitCode: compile.code ?? null,
      durationMs: roundMs(compile.wall_time),
      error: "Compilation failed",
    };
  }

  if (!run) {
    throw new PistonError("invalid_response", "Piston response did not include a run result");
  }

  const compileOutput = nonEmpty(compile?.output);
  const compileDuration = compile?.wall_time ?? 0;
  const durationMs = roundMs(compileDuration + (run.wall_time ?? 0));

  if (run.status === "TO") {
    return {
      status: "TIMED_OUT",
      stdout: run.stdout,
      stderr: run.stderr,
      compileOutput,
      exitCode: run.code,
      durationMs,
      error: run.message ?? "Execution timed out",
    };
  }

  return {
    status: "COMPLETED",
    stdout: run.stdout,
    stderr: run.stderr,
    compileOutput,
    exitCode: run.code,
    durationMs,
    error: null,
  };
}

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const name = (error as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function extractPistonMessage(text: string): string | null {
  if (!text) {
    return null;
  }

  try {
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed.message === "string" && parsed.message.trim().length > 0) {
      return parsed.message.trim();
    }
  } catch {
    // Fall through to the raw body.
  }

  return text.trim().slice(0, 500) || null;
}

/**
 * Minimal HTTP client for a self-hosted Piston instance. It never executes
 * user code itself; it only translates CodeHive requests into Piston's
 * `/api/v2/execute` contract.
 */
export class PistonClient implements PistonExecutor {
  private readonly baseUrl: string;
  private readonly requestTimeoutMs: number;
  private readonly runTimeoutMs: number;
  private readonly compileTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: PistonClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "http://localhost:2000").replace(/\/+$/, "");
    this.requestTimeoutMs = options.requestTimeoutMs ?? 25_000;
    this.runTimeoutMs = options.runTimeoutMs ?? 5_000;
    this.compileTimeoutMs = options.compileTimeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async execute(request: PistonExecuteRequest): Promise<NormalizedExecutionResult> {
    const runtime = PISTON_RUNTIMES[request.language];

    if (!runtime) {
      throw new PistonError("rejected", `Unsupported language: ${request.language}`);
    }

    const body = {
      language: runtime.language,
      version: runtime.version,
      files: [{ name: runtime.fileName, content: request.code }],
      stdin: request.stdin,
      run_timeout: this.runTimeoutMs,
      compile_timeout: this.compileTimeoutMs,
    };

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/v2/execute`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      });
    } catch (error) {
      throw this.requestFailure(error);
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw this.requestFailure(error);
    }

    if (!response.ok) {
      const detail = extractPistonMessage(text);
      const suffix = detail ? `: ${detail}` : "";

      if (response.status >= 500 || response.status === 429) {
        throw new PistonError("unavailable", `Piston responded with ${response.status}${suffix}`);
      }

      throw new PistonError(
        "rejected",
        `Piston rejected the execution request (${response.status})${suffix}`,
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch (error) {
      throw new PistonError("invalid_response", "Piston returned a non-JSON response", {
        cause: error,
      });
    }

    return normalizePistonResult(payload);
  }

  private requestFailure(error: unknown): PistonError {
    if (isTimeoutError(error)) {
      return new PistonError(
        "timeout",
        `Piston did not respond within ${this.requestTimeoutMs}ms`,
        { cause: error },
      );
    }

    return new PistonError("unavailable", "Could not reach the Piston code runner", {
      cause: error,
    });
  }
}
