import { env } from "../env.js";

/**
 * Room-scoped limits. Tests raise them so suites can exercise the full
 * authorization matrix without tripping the limiter.
 */
export const mutationRateLimit = {
  rateLimit: {
    max: env.NODE_ENV === "test" ? 10_000 : 60,
    timeWindow: "1 minute",
  },
};

export const readRateLimit = {
  rateLimit: {
    max: env.NODE_ENV === "test" ? 10_000 : 300,
    timeWindow: "1 minute",
  },
};

export const jobRateLimit = {
  rateLimit: {
    max: env.NODE_ENV === "test" ? 10_000 : 20,
    timeWindow: "1 minute",
  },
};
