type LogLevel = "info" | "warn" | "error";
type LogMeta = Record<string, unknown>;

export interface ProcessorLogger {
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
  error(message: string, meta?: LogMeta): void;
}

function write(level: LogLevel, message: string, meta?: LogMeta): void {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    service: "worker",
    message,
    ...meta,
  });

  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger: ProcessorLogger = {
  info: (message, meta) => write("info", message, meta),
  warn: (message, meta) => write("warn", message, meta),
  error: (message, meta) => write("error", message, meta),
};
