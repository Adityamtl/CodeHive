import { APIConnectionTimeoutError, APIError } from "groq-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  buildReviewMessages,
  classifyGroqError,
  CodeReviewer,
  DEFAULT_GROQ_MODEL,
  parseReviewOutput,
  REVIEW_NOT_CONFIGURED_MESSAGE,
  ReviewError,
  type ReviewCompletionRequest,
  type ReviewCompletionResult,
  type ReviewCompletionFn,
} from "../src/reviewer.js";

const validReview = {
  summary: "The helper is correct for numbers but does not validate its inputs.",
  findings: [
    {
      severity: "warning",
      title: "Missing input validation",
      detail: "add() assumes both arguments are numbers.",
      line: 2,
      suggestion: "Validate or coerce inputs before adding.",
    },
    {
      severity: "info",
      title: "Missing tests",
      detail: "Add unit tests for negative numbers and zero.",
    },
  ],
};

function completion(content: string | null): ReviewCompletionResult {
  return { choices: [{ message: { content } }] };
}

function fakeCompletion(
  implementation: (request: ReviewCompletionRequest) => Promise<ReviewCompletionResult>,
) {
  const fn = vi.fn(implementation);
  return { fn, complete: fn as unknown as ReviewCompletionFn };
}

describe("parseReviewOutput", () => {
  it("parses a plain JSON review and normalizes optional fields to null", () => {
    const parsed = parseReviewOutput(JSON.stringify(validReview));

    expect(parsed).toEqual({
      summary: validReview.summary,
      findings: [
        {
          severity: "warning",
          title: "Missing input validation",
          detail: "add() assumes both arguments are numbers.",
          line: 2,
          suggestion: "Validate or coerce inputs before adding.",
        },
        {
          severity: "info",
          title: "Missing tests",
          detail: "Add unit tests for negative numbers and zero.",
          line: null,
          suggestion: null,
        },
      ],
    });
  });

  it("accepts JSON wrapped in markdown fences or surrounding prose", () => {
    const fenced = `Here is my review:\n\`\`\`json\n${JSON.stringify(validReview)}\n\`\`\`\n`;
    expect(parseReviewOutput(fenced).summary).toBe(validReview.summary);

    const prose = `Sure! ${JSON.stringify(validReview)} Let me know if you need more.`;
    expect(parseReviewOutput(prose).findings).toHaveLength(2);
  });

  it("rejects output that is not JSON or does not match the review schema", () => {
    const invalidPayloads = [
      "not json at all",
      JSON.stringify({ summary: "Missing findings" }),
      JSON.stringify({
        summary: "Bad severity",
        findings: [{ severity: "critical", title: "x", detail: "y" }],
      }),
      JSON.stringify({ summary: "", findings: [] }),
      JSON.stringify({
        summary: "Too many findings",
        findings: Array.from({ length: 21 }, (_, i) => ({
          severity: "info",
          title: `t${i}`,
          detail: "d",
        })),
      }),
    ];

    for (const payload of invalidPayloads) {
      expect(() => parseReviewOutput(payload)).toThrowError(ReviewError);
    }

    try {
      parseReviewOutput("not json at all");
    } catch (error) {
      expect((error as ReviewError).kind).toBe("invalid_output");
      expect((error as ReviewError).retryable).toBe(false);
    }
  });
});

describe("buildReviewMessages", () => {
  it("includes the language, the user's code, and JSON output requirements", () => {
    const messages = buildReviewMessages("python", "def add(a, b):\n    return a + b\n");

    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe("system");
    expect(messages[0]!.content).toContain("JSON");
    expect(messages[0]!.content).toContain("findings");
    expect(messages[1]!.role).toBe("user");
    expect(messages[1]!.content).toContain("Language: python");
    expect(messages[1]!.content).toContain("def add(a, b):");
  });
});

describe("classifyGroqError", () => {
  it("classifies rate limits, credential failures, and outages", () => {
    const rateLimited = classifyGroqError(new APIError(429, {}, "rate limited", new Headers()));
    expect(rateLimited).toMatchObject({ kind: "rate_limited", retryable: true });

    const unauthorized = classifyGroqError(new APIError(401, {}, "unauthorized", new Headers()));
    expect(unauthorized).toMatchObject({ kind: "not_configured", retryable: false });

    const outage = classifyGroqError(new APIError(503, {}, "unavailable", new Headers()));
    expect(outage).toMatchObject({ kind: "unavailable", retryable: true });

    const timeout = classifyGroqError(new APIConnectionTimeoutError());
    expect(timeout).toMatchObject({ kind: "unavailable", retryable: true });

    const network = classifyGroqError(new Error("socket hang up"));
    expect(network).toMatchObject({ kind: "unavailable", retryable: true });

    const duckTyped = classifyGroqError({ status: 429 });
    expect(duckTyped).toMatchObject({ kind: "rate_limited", retryable: true });
  });
});

describe("CodeReviewer", () => {
  it("fails with not_configured when no Groq API key is available", async () => {
    const reviewer = new CodeReviewer({ apiKey: "   " });

    expect(reviewer.isConfigured).toBe(false);
    await expect(reviewer.review("javascript", "console.log(1);")).rejects.toMatchObject({
      name: "ReviewError",
      kind: "not_configured",
      retryable: false,
      message: REVIEW_NOT_CONFIGURED_MESSAGE,
    });
    expect(REVIEW_NOT_CONFIGURED_MESSAGE).toContain("GROQ_API_KEY");
  });

  it("sends a strict JSON request to the model and returns the validated review", async () => {
    const { fn, complete } = fakeCompletion(async () => completion(JSON.stringify(validReview)));
    const reviewer = new CodeReviewer({ apiKey: "test-key", model: "test-model", complete });

    expect(reviewer.isConfigured).toBe(true);
    expect(reviewer.model).toBe("test-model");

    const result = await reviewer.review("javascript", "function add(a, b) { return a + b; }");

    expect(result.summary).toBe(validReview.summary);
    expect(result.findings).toHaveLength(2);
    expect(fn).toHaveBeenCalledTimes(1);

    const request = fn.mock.calls[0]![0];
    expect(request).toMatchObject({
      model: "test-model",
      temperature: 0.1,
      max_tokens: 1_500,
      response_format: { type: "json_object" },
    });
    expect(request.messages[1]!.content).toContain("function add(a, b) { return a + b; }");
  });

  it("uses the default Groq model when none is configured", () => {
    const reviewer = new CodeReviewer({ complete: async () => completion("{}") });
    expect(reviewer.model).toBe(DEFAULT_GROQ_MODEL);
    expect(DEFAULT_GROQ_MODEL).toBe("llama-3.3-70b-versatile");
  });

  it("classifies provider errors from the completion call", async () => {
    const rateLimited = new CodeReviewer({
      complete: async () => {
        throw new APIError(429, {}, "rate limited", new Headers());
      },
    });
    await expect(rateLimited.review("javascript", "1;")).rejects.toMatchObject({
      kind: "rate_limited",
      retryable: true,
    });

    const badCredentials = new CodeReviewer({
      complete: async () => {
        throw new APIError(401, {}, "bad key", new Headers());
      },
    });
    await expect(badCredentials.review("javascript", "1;")).rejects.toMatchObject({
      kind: "not_configured",
      retryable: false,
    });
  });

  it("treats empty or schema-invalid model content as non-retryable invalid_output", async () => {
    const empty = new CodeReviewer({ complete: async () => completion(null) });
    await expect(empty.review("javascript", "1;")).rejects.toMatchObject({
      kind: "invalid_output",
      retryable: false,
    });

    const malformed = new CodeReviewer({
      complete: async () => completion("Here you go: { not json }"),
    });
    await expect(malformed.review("javascript", "1;")).rejects.toMatchObject({
      kind: "invalid_output",
      retryable: false,
    });
  });
});
