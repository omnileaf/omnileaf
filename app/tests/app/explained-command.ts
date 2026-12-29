import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { isRecord } from "./json.ts";

const SECOND_MS = 1000;
const QUOTED_CHARACTERS = 4000;

const run = promisify(execFile);

export interface CommandOptions {
  readonly timeout: number;
  readonly maxBuffer?: number;
  readonly env?: NodeJS.ProcessEnv;
}

export function howItEnded(
  error: Readonly<Record<string, unknown>>,
  timeout: number,
): string {
  const { code, killed, signal } = error;
  if (typeof code === "string") {
    return code;
  }
  if (killed === true) {
    return `stopped by our time limit of ${String(timeout / SECOND_MS)} s with ${String(signal)}`;
  }
  return typeof signal === "string"
    ? `ended by ${signal}, not by our time limit`
    : `exit code ${String(code)}`;
}

function printed(output: unknown): string {
  const text = typeof output === "string" ? output.trim() : "";
  if (text === "") {
    return "nothing";
  }
  return text.length > QUOTED_CHARACTERS
    ? `the last ${String(QUOTED_CHARACTERS)} of ${String(text.length)} characters: ${text.slice(-QUOTED_CHARACTERS)}`
    : text;
}

/** Keeps the error Node made, since callers read its fields, and puts in its message what Node leaves out. */
function explain(error: unknown, command: string, timeout: number): unknown {
  if (error instanceof Error && isRecord(error)) {
    error.message = [
      `Command failed: ${command}`,
      howItEnded(error, timeout),
      `stdout: ${printed(error.stdout)}`,
      `stderr: ${printed(error.stderr)}`,
    ].join("\n");
  }
  return error;
}

export async function runExplained(
  command: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<string> {
  try {
    const { stdout } = await run(command, args, options);
    return stdout;
  } catch (error) {
    throw explain(error, [command, ...args].join(" "), options.timeout);
  }
}
