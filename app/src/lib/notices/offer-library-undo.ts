import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import { commands } from "#lib/ipc/bindings.ts";

import type { Notices } from "./notices.ts";
import { retryableUndo } from "./retryable-undo.ts";

export function offerLibraryUndo(
  notices: Pick<Notices, "offerUndo" | "show">,
  title: string,
  id: Parameters<typeof commands.undoLibraryChange>[0],
  onRestored?: () => void | Promise<void>,
): void {
  notices.offerUndo({
    title,
    undo: retryableUndo(
      notices,
      async () => {
        try {
          const restored = await commands.undoLibraryChange(id);
          if (restored.status === "ok") {
            switch (restored.data) {
              case "restored":
                return { status: "ok" };
              case "nameTaken":
                return { status: "refused" };
              case "unavailable":
                return { status: "unavailable" };
            }
          }
          if (isCoreFailure(restored.error)) {
            return restored;
          }
          reportFailure(restored.error);
        } catch (error) {
          reportFailure(error);
        }
        return { status: "refused" };
      },
      onRestored,
    ),
    commit: () => {
      void commands.dismissLibraryUndo(id).catch(reportFailure);
    },
  });
}
