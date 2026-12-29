import type { LanguageId } from "@codehive/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  normalizePistonResult,
  PISTON_RUNTIMES,
  PistonClient,
  PistonError,
} from "../src/piston.js";

const completedResponse = {
  language: "javascript",
  version: "20.11.1",
  run: {
    signal: null,
    stdout: "42\n",
    stderr: "",
    code: 0,
    output: "42\n",
    memory: 1_024,
    message: null,
    status: null,
    cpu_time: 10,
    wall_time: 25.4,
  },
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Piston runtime mapping", () => {
  it("pins every supported language to an installed runtime and file name", () => {
    expect(PISTON_RUNTIMES).toEqual({
      javascript: { language: "javascript", version: "20.11.1", fileName: "main.js" },
      typescript: { language: "typescript", version: "5.0.3", fileName: "main" },
      python: { language: "python", version: "3.9.4", fileName: "main.py" },
      cpp: { language: "c++", version: "10.2.0", fileName: "main" },
      java: { language: "java", version: "15.0.2", fileName: "Main" },
      c: { language: "c", version: "10.2.0", fileName: "main" },
      go: { language: "go", version: "1.16.2", fileName: "main" },
      rust: { language: "rust", version: "1.68.2", fileName: "main.rs" },
    });
  });
});

describe("normalizePistonResult", () => {
  it("treats a finished program with a zero exit code as COMPLETED", () => {
    expect(normalizePistonResult(completedResponse)).toEqual({
      status: "COMPLETED",
      stdout: "42\n",
      stderr: "",
      compileOutput: null,
      exitCode: 0,
      durationMs: 25,
      error: null,
    });
  });

  it("treats a runtime error or nonzero exit as COMPLETED with the exit code preserved", () => {
    const result = normalizePistonResult({
      run: {
        signal: null,
        stdout: "",
        stderr: "Error: boom\n",
        code: 1,
        output: "Error: boom\n",
        memory: 1_024,
        message: null,
        status: "RE",
        cpu_time: 10,
        wall_time: 33,
      },
    });

    expect(result).toEqual({
      status: "COMPLETED",
      stdout: "",
      stderr: "Error: boom\n",
      compileOutput: null,
      exitCode: 1,
      durationMs: 33,
      error: null,
    });
  });

  it("includes compile time in duration and surfaces successful compile output as null", () => {
    const result = normalizePistonResult({
      compile: {
        signal: null,
        stdout: "",
        stderr: "",
        code: 0,
        output: "",
        wall_time: 100.2,
      },
      run: {
        signal: null,
        stdout: "ok\n",
        stderr: "",
        code: 0,
        output: "ok\n",
        wall_time: 20.2,
      },
    });

    expect(result.status).toBe("COMPLETED");
    expect(result.durationMs).toBe(120);
    expect(result.compileOutput).toBeNull();
  });

  it("maps compilation failures to FAILED even when Piston still returns a copied run", () => {
    const result = normalizePistonResult({
      compile: {
        stdout: "",
        stderr: "",
        code: 2,
        output: "main.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n",
        message: "Exited with error status 2",
        status: "RE",
        wall_time: 700,
      },
      run: {
        stdout: "main.ts(1,7): error TS2322\n",
        stderr: "",
        code: 2,
        status: "RE",
      },
    });

    expect(result).toEqual({
      status: "FAILED",
      stdout: null,
      stderr: null,
      compileOutput:
        "main.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.\n",
      exitCode: 2,
      durationMs: 700,
      error: "Compilation failed",
    });
  });

  it("maps compilation failures that omit the run stage to FAILED", () => {
    const result = normalizePistonResult({
      compile: {
        code: 1,
        stdout: "",
        stderr: "main.cpp:1: error: missing_symbol\n",
        wall_time: 61,
      },
    });

    expect(result.status).toBe("FAILED");
    expect(result.compileOutput).toBe("main.cpp:1: error: missing_symbol\n");
    expect(result.exitCode).toBe(1);
  });

  it("maps Piston wall-clock timeouts to TIMED_OUT", () => {
    const result = normalizePistonResult({
      run: {
        signal: "SIGKILL",
        stdout: "",
        stderr: "",
        code: null,
        output: "",
        message: "Time limit exceeded (wall clock)",
        status: "TO",
        cpu_time: 31,
        wall_time: 1_102,
      },
    });

    expect(result).toEqual({
      status: "TIMED_OUT",
      stdout: "",
      stderr: "",
      compileOutput: null,
      exitCode: null,
      durationMs: 1_102,
      error: "Time limit exceeded (wall clock)",
    });
  });

  it("rejects malformed Piston payloads as invalid responses", () => {
    expect(() => normalizePistonResult({})).toThrowError(PistonError);
    expect(() => normalizePistonResult({ run: "nope" })).toThrowError(PistonError);
    expect(() => normalizePistonResult(null)).toThrowError(PistonError);

    try {
      normalizePistonResult({});
    } catch (error) {
      expect(error).toBeInstanceOf(PistonError);
      expect((error as PistonError).kind).toBe("invalid_response");
      expect((error as PistonError).retryable).toBe(false);
    }
  });
});

describe("PistonClient", () => {
  it("posts the pinned runtime, file, stdin, and timeouts to Piston", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse(completedResponse),
    );
    const client = new PistonClient({
      baseUrl: "http://piston.test/",
      requestTimeoutMs: 20_000,
      runTimeoutMs: 4_000,
      compileTimeoutMs: 9_000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await client.execute({
      language: "java",
      code: "public class Main {}",
      stdin: "hello",
    });

    expect(result.status).toBe("COMPLETED");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://piston.test/api/v2/execute");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      language: "java",
      version: "15.0.2",
      files: [{ name: "Main", content: "public class Main {}" }],
      stdin: "hello",
      run_timeout: 4_000,
      compile_timeout: 9_000,
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("maps 5xx and 429 responses to retryable unavailable errors with Piston's message", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ message: "runner pool exhausted" }, 503));
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "python", code: "print(1)", stdin: "" }),
    ).rejects.toMatchObject({
      name: "PistonError",
      kind: "unavailable",
      retryable: true,
      message: "Piston responded with 503: runner pool exhausted",
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "slow down" }, 429));

    await expect(
      client.execute({ language: "python", code: "print(1)", stdin: "" }),
    ).rejects.toMatchObject({ kind: "unavailable", retryable: true });
  });

  it("maps 4xx responses to non-retryable rejected errors", async () => {
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      fetchImpl: (async () =>
        jsonResponse(
          { message: "run_timeout cannot exceed the configured limit of 3000" },
          400,
        )) as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "javascript", code: "1;", stdin: "" }),
    ).rejects.toMatchObject({
      kind: "rejected",
      retryable: false,
      message:
        "Piston rejected the execution request (400): run_timeout cannot exceed the configured limit of 3000",
    });
  });

  it("rejects unsupported languages without calling Piston", async () => {
    const fetchMock = vi.fn();
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "cobol" as LanguageId, code: "DISPLAY 1.", stdin: "" }),
    ).rejects.toMatchObject({ kind: "rejected", retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps network failures to retryable unavailable errors", async () => {
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      fetchImpl: (async () => {
        throw new TypeError("fetch failed");
      }) as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "python", code: "print(1)", stdin: "" }),
    ).rejects.toMatchObject({
      kind: "unavailable",
      retryable: true,
      message: "Could not reach the Piston code runner",
    });
  });

  it("maps request timeouts to retryable timeout errors", async () => {
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      requestTimeoutMs: 1_500,
      fetchImpl: (async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }) as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "python", code: "print(1)", stdin: "" }),
    ).rejects.toMatchObject({
      kind: "timeout",
      retryable: true,
      message: "Piston did not respond within 1500ms",
    });
  });

  it("maps non-JSON success bodies to invalid_response", async () => {
    const client = new PistonClient({
      baseUrl: "http://piston.test",
      fetchImpl: (async () =>
        new Response("<html>proxy error</html>", { status: 200 })) as unknown as typeof fetch,
    });

    await expect(
      client.execute({ language: "javascript", code: "1;", stdin: "" }),
    ).rejects.toMatchObject({ kind: "invalid_response", retryable: false });
  });
});
