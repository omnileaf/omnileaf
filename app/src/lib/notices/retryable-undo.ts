import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import { m } from "#lib/paraglide/messages.js";

import { failureNotice, type Outcome } from "./notice-failure.ts";
import type { Notices } from "./notices.ts";

export function retryableUndo(
  notices: Pick<Notices, "show">,
  restore: () => Promise<
    Outcome | { readonly status: "refused" | "unavailable" }
  >,
  onRestored?: () => void | Promise<void>,
  showRetry?: (run: () => void) => void,
): () => void {
  let canRun = true;

  function run(): void {
    if (!canRun) {
      return;
    }
    canRun = false;
    void restore()
      .then((restored) => {
        if (restored.status === "ok") {
          return onRestored?.();
        }
        if (restored.status === "unavailable") {
          notices.show(failureNotice(m.undo_no_longer_available()));
          return;
        }
        if (restored.status === "error" && !isCoreFailure(restored.error)) {
          reportFailure(restored.error);
          return;
        }
        canRun = true;
        if (showRetry !== undefined) {
          showRetry(run);
        } else {
          notices.show({
            ...failureNotice(m.undo_failed()),
            action: { label: m.undo_action(), run },
          });
        }
      })
      .catch(reportFailure);
  }

  return run;
}
