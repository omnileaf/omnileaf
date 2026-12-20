import { commands } from "#lib/ipc/bindings.ts";
import { PROBLEM_REPORT } from "#lib/problem-report/problem-report.ts";
import { reportCaptureForDocument } from "#lib/problem-report/report-capture.svelte.ts";

import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ depends }) => {
  depends(PROBLEM_REPORT);
  const shown = reportCaptureForDocument().keepsReport
    ? await commands.shownProblemReport()
    : null;
  return {
    report:
      shown === null
        ? await commands.problemReport()
        : { status: "ok" as const, data: shown },
  };
};
