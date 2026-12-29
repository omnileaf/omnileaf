import { homedir } from "node:os";

const LOG_LINE = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/;
const SHOWS_SETTINGS = /\b(?:environment\w*|arguments|argv)\b/i;
const TWO_VARIABLES = /(?:\b[A-Z][A-Z0-9_]{2,}=.*){2}/;
const LONGEST_LINE = 400;

const TOKENS = /\b(?:gh[a-z]_|github_pat_|eyJ)[\w.-]+/g;
const BEARER = /\b(bearer\s+)\S+/gi;
const NAMED_SECRETS =
  /((?:token|secret|password|passwd|credential|api[-_]?key)[\w-]*(?:\s*[=:]\s*|\s+))(?:"[^"]*"|[^\s"]+)/gi;

/** A run's saved files are public, so what looks like a secret is hidden, and the home folder's name with it. */
export function withoutSecrets(text: string): string {
  return text
    .replaceAll(TOKENS, "…")
    .replaceAll(BEARER, "$1…")
    .replaceAll(NAMED_SECRETS, "$1…")
    .replaceAll(homedir(), "~");
}

function isPublic(line: string): boolean {
  return (
    LOG_LINE.test(line) &&
    !SHOWS_SETTINGS.test(line) &&
    !TWO_VARIABLES.test(line)
  );
}

/** The system log prints a process's environment and arguments on lines of their own, without a time, under the line they belong to. */
export function publicLines(log: string): string {
  return log
    .split("\n")
    .filter(isPublic)
    .map((line) => withoutSecrets(line).slice(0, LONGEST_LINE))
    .join("\n");
}

export function lastOf(log: string, characters: number): string {
  if (log.length <= characters) {
    return log;
  }
  const kept = log.slice(-characters - 1);
  const wholeLines = kept.slice(kept.indexOf("\n") + 1);
  const count = (lines: string) => String(lines.split("\n").length);
  return `only the last ${count(wholeLines)} of ${count(log)} lines, to stay under ${String(characters)} characters\n${wholeLines}`;
}
