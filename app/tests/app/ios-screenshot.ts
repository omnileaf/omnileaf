import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { capability } from "./app-under-test.ts";
import { runExplained } from "./explained-command.ts";

const SIMCTL_TIMEOUT_MS = 30_000;
const SCREENSHOT = fileURLToPath(
  new URL("../../test-results/screen.bmp", import.meta.url),
);

/** The whole screen as an uncompressed bitmap, the system's own parts included. */
export async function screenshotOnSimulator(): Promise<Buffer> {
  await runExplained(
    "xcrun",
    [
      "simctl",
      "io",
      capability("appium:udid"),
      "screenshot",
      "--type=bmp",
      SCREENSHOT,
    ],
    { timeout: SIMCTL_TIMEOUT_MS },
  );
  return readFile(SCREENSHOT);
}
