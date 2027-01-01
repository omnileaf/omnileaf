import { afterAll } from "vitest";

import { saveAppCrashReports } from "./app-crash-reports.ts";
import { capability } from "./app-under-test.ts";
import { APP_START_FILES, fileNameFor, specName } from "./failed-screen.ts";
import { lookFirstAtFailures } from "./first-look.ts";
import { saveMacState } from "./mac-state.ts";
import {
  hasFailureIn,
  saveStartLogs,
  simulatorAndMacLogs,
  startLogsSpan,
} from "./start-logs.ts";

const LOG_LIMIT_MS = 45_000;
const HOOK_TIMEOUT_MS = 90_000;

const startedAt = Date.now();

lookFirstAtFailures((failed) => saveMacState(fileNameFor(failed)));

/** Registered before a spec's own hooks, and so run after them, when a failed set-up is known too. */
// eslint-disable-next-line no-empty-pattern -- Vitest refuses a hook whose first argument is not taken apart
afterAll(async ({}, file) => {
  if (!hasFailureIn(file)) {
    return;
  }
  const spec = specName(file.name);
  const span = startLogsSpan(startedAt, Date.now());
  await saveMacState(spec);
  await saveAppCrashReports(spec, startedAt);
  await saveStartLogs({
    sources: simulatorAndMacLogs(capability("appium:udid")),
    span,
    folder: APP_START_FILES,
    spec,
    limitMs: LOG_LIMIT_MS,
  });
}, HOOK_TIMEOUT_MS);
