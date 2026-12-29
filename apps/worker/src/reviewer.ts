import {
  reviewOutputSchema,
  type LanguageId,
  type ReviewFinding,
  type ReviewOutput,
} from "@codehive/contracts";
import Groq, { APIConnectionError, APIConnectionTimeoutError, APIError } from "groq-sdk";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export const REVIEW_NOT_CONFIGURED_MESSAGE =
  "AI review is not configured on this server (GROQ_API_KEY is missing)";

export type ReviewErrorKind = "not_configured" | "rate_limited" | "unavailable" | "invalid_output";

export class ReviewError extends Error {
  constructor(
    public readonly kind: ReviewErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ReviewError";
  }

  get retryable(): boolean {
    return this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

export interface ReviewCompletionRequest {
  model: string;
  messages: Array<{ role: "system" | "user"; content: string }>;
  temperature: number;
  max_tokens: number;
  response_format: { type: "json_object" };
}

export interface ReviewCompletionResult {
  choices: Array<{ message?: { content?: string | null } }>;
}

export type ReviewCompletionFn = (
  request: ReviewCompletionRequest,
) => Promise<ReviewCompletionResult>;

export interface CodeReviewerOptions {
  apiKey?: string;
  model?: string;
  /** Test seam; defaults to calling Groq's chat completions API. */
  complete?: ReviewCompletionFn;
}

export interface ReviewGenerator {
  review(language: LanguageId, code: string): Promise<ReviewOutput>;
}

const SYSTEM_PROMPT = [
  "You are a concise senior code reviewer for CodeHive, a collaborative coding workspace.",
  "Review the submitted code for correctness, reliability, security, edge cases, and readability.",
  "Do not rewrite the whole program. Focus on concrete, actionable observations.",
  "Respond with a single JSON object and nothing else, using this exact shape:",
  '{"summary": string, "findings": [{"severity": "error" | "warning" | "info", "title": string, "detail": string, "line": number | null, "suggestion": string | null}]}',
  "Rules:",
  "- summary: 1-3 sentences describing overall quality and the most important issue (max 4000 characters).",
  "- findings: at most 8 items, most severe first; return an empty array when the code has no notable issues.",
  "- line: a 1-based line number from the submitted code when the finding maps to a specific line, otherwise null.",
  '- Use severity "error" for bugs, crashes, or security holes; "warning" for risky behavior or meaningful code smells; "info" for minor suggestions.',
].join("\n");

export function buildReviewMessages(
  language: LanguageId,
  code: string,
): Array<{ role: "system" | "user"; content: string }> {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: `Language: ${language}\n\nReview this code:\n<code>\n${code}\n</code>`,
    },
  ];
}

function normalizeFindings(findings: ReviewFinding[]) {
  return findings.map((finding) => ({
    severity: finding.severity,
    title: finding.title,
    detail: finding.detail,
    line: finding.line ?? null,
    suggestion: finding.suggestion ?? null,
  }));
}

/**
 * Parses raw model output into a validated review. Models occasionally wrap
 * JSON in prose or markdown fences, so a few strict candidates are attempted
 * before giving up with `invalid_output`.
 */
export function parseReviewOutput(raw: string): ReviewOutput {
  const candidates: string[] = [raw.trim()];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);

  if (fenced?.[1]) {
    candidates.push(fenced[1].trim());
  }

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");

  if (start >= 0 && end > start) {
    candidates.push(raw.slice(start, end + 1));
  }

  for (const candidate of candidates) {
    let json: unknown;
    try {
      json = JSON.parse(candidate);
    } catch {
      continue;
    }

    const parsed = reviewOutputSchema.safeParse(json);

    if (parsed.success) {
      return {
        summary: parsed.data.summary,
        findings: normalizeFindings(parsed.data.findings),
      };
    }
  }

  throw new ReviewError(
    "invalid_output",
    "The AI review service returned a response that does not match the review schema",
  );
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

export function classifyGroqError(error: unknown): ReviewError {
  if (error instanceof ReviewError) {
    return error;
  }

  if (error instanceof APIConnectionTimeoutError) {
    return new ReviewError("unavailable", "The AI review service timed out", { cause: error });
  }

  if (error instanceof APIConnectionError) {
    return new ReviewError("unavailable", "Could not reach the AI review service", {
      cause: error,
    });
  }

  if (error instanceof APIError) {
    const status = typeof error.status === "number" ? error.status : undefined;
    return classifyStatus(status, error);
  }

  // Duck-typed errors (for example from proxies or test doubles) that expose a
  // numeric status property.
  const status = errorStatus(error);
  if (status !== undefined) {
    return classifyStatus(status, error);
  }

  return new ReviewError("unavailable", "The AI review service failed unexpectedly", {
    cause: error,
  });
}

function classifyStatus(status: number | undefined, cause: unknown): ReviewError {
  if (status === 429) {
    return new ReviewError("rate_limited", "The AI review service rate limited the request", {
      cause,
    });
  }

  if (status === 401 || status === 403) {
    return new ReviewError(
      "not_configured",
      "The AI review service rejected the server credentials",
      {
        cause,
      },
    );
  }

  if (status === undefined) {
    return new ReviewError("unavailable", "The AI review service failed unexpectedly", { cause });
  }

  return new ReviewError("unavailable", `The AI review service failed with status ${status}`, {
    cause,
  });
}

export class CodeReviewer implements ReviewGenerator {
  readonly model: string;
  private readonly complete: ReviewCompletionFn | null;

  constructor(options: CodeReviewerOptions = {}) {
    this.model = options.model ?? DEFAULT_GROQ_MODEL;

    if (options.complete) {
      this.complete = options.complete;
    } else if (options.apiKey?.trim()) {
      const client = new Groq({
        apiKey: options.apiKey.trim(),
        maxRetries: 0,
        timeout: 30_000,
      });

      this.complete = async (request) =>
        client.chat.completions.create(request) as Promise<ReviewCompletionResult>;
    } else {
      this.complete = null;
    }
  }

  get isConfigured(): boolean {
    return this.complete !== null;
  }

  async review(language: LanguageId, code: string): Promise<ReviewOutput> {
    if (!this.complete) {
      throw new ReviewError("not_configured", REVIEW_NOT_CONFIGURED_MESSAGE);
    }

    let result: ReviewCompletionResult;
    try {
      result = await this.complete({
        model: this.model,
        messages: buildReviewMessages(language, code),
        temperature: 0.1,
        max_tokens: 1500,
        response_format: { type: "json_object" },
      });
    } catch (error) {
      throw classifyGroqError(error);
    }

    const content = result.choices[0]?.message?.content;

    if (typeof content !== "string" || content.trim().length === 0) {
      throw new ReviewError("invalid_output", "The AI review service returned an empty response");
    }

    return parseReviewOutput(content);
  }
}
