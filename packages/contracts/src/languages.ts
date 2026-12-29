import { z } from "zod";

export const LANGUAGE_IDS = [
  "javascript",
  "typescript",
  "python",
  "cpp",
  "java",
  "c",
  "go",
  "rust",
] as const;

export const languageSchema = z.enum(LANGUAGE_IDS);
export type LanguageId = z.infer<typeof languageSchema>;

export interface LanguageOption {
  id: LanguageId;
  label: string;
  extension: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { id: "javascript", label: "JavaScript", extension: "js" },
  { id: "typescript", label: "TypeScript", extension: "ts" },
  { id: "python", label: "Python", extension: "py" },
  { id: "cpp", label: "C++", extension: "cpp" },
  { id: "java", label: "Java", extension: "java" },
  { id: "c", label: "C", extension: "c" },
  { id: "go", label: "Go", extension: "go" },
  { id: "rust", label: "Rust", extension: "rs" },
] as const;

export const DEFAULT_LANGUAGE: LanguageId = "javascript";

export function isLanguageId(value: string): value is LanguageId {
  return (LANGUAGE_IDS as readonly string[]).includes(value);
}
