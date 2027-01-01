import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { APP_START_FILES } from "./failed-screen.ts";
import { withoutSecrets } from "./public-log.ts";

const OUR_CRASH_REPORT = /^Omnileaf[-_]\d{4}-\d\d-\d\d.*\.ips$/;

interface Asked {
  readonly from?: string;
  readonly folder?: string;
}

/** Never throws, so a test still fails for its own reason when its crash reports can't be saved. */
export async function saveAppCrashReports(
  spec: string,
  startedAt: number,
  {
    from = join(homedir(), "Library/Logs/DiagnosticReports"),
    folder = APP_START_FILES,
  }: Asked = {},
): Promise<void> {
  try {
    const reports = (await readdir(from)).filter((name) =>
      OUR_CRASH_REPORT.test(name),
    );
    await mkdir(folder, { recursive: true });
    for (const report of reports) {
      const path = join(from, report);
      if ((await stat(path)).mtimeMs >= startedAt) {
        const text = withoutSecrets(await readFile(path, "utf8"));
        await writeFile(join(folder, `${spec}.${report}`), text);
      }
    }
  } catch (error) {
    console.error(`could not save the crash reports of ${spec}:`, error);
  }
}
