import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import { commands } from "#lib/ipc/bindings.ts";

import type { Notices, UndoOffer } from "./notices.ts";
import { retryableUndo } from "./retryable-undo.ts";

type LibraryUndoId = Parameters<typeof commands.undoLibraryChange>[0];

type Restore = () => ReturnType<typeof commands.undoLibraryChange>;
type WaitForRestore = (
  restore: Restore,
) => Promise<Awaited<ReturnType<Restore>> | undefined>;

const REPLY_WINDOW_MS = 5_000;
const DISMISS_ATTEMPTS = 3;

export async function replyWithinWindow<T>(
  request: () => Promise<T>,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const missing = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
    }, REPLY_WINDOW_MS);
  });
  try {
    return await Promise.race([request(), missing]);
  } finally {
    clearTimeout(timer);
  }
}

async function dismiss(id: LibraryUndoId): Promise<void> {
  for (let attempt = 0; attempt < DISMISS_ATTEMPTS; attempt += 1) {
    try {
      const reply = await replyWithinWindow(() =>
        commands.dismissLibraryUndo(id),
      );
      if (reply?.status === "ok") {
        return;
      }
    } catch (error) {
      reportFailure(error);
    }
  }
}

export function offerLibraryUndo(
  notices: Pick<Notices, "offerUndo" | "show" | "showUndoRetry">,
  message: string | Pick<UndoOffer, "title" | "body" | "runsIntoTitle">,
  id: LibraryUndoId,
  completion?:
    | (() => void | Promise<void>)
    | {
        readonly restore: (wait: WaitForRestore) => ReturnType<WaitForRestore>;
        readonly onRestored?: (() => void | Promise<void>) | undefined;
      },
): void {
  const onRestored =
    typeof completion === "function" ? completion : completion?.onRestored;
  const expire = (): void => {
    void dismiss(id);
  };
  let finished: Promise<void> | undefined;
  let withdrawRetry: (() => void) | undefined;
  const isFinished = (): boolean => finished !== undefined;
  const wait: WaitForRestore = (restore) =>
    replyWithinWindow(async () => {
      const result = await restore();
      if (
        result.status === "ok" &&
        result.data === "restored" &&
        finished === undefined
      ) {
        expire();
        withdrawRetry?.();
        finished = Promise.resolve().then(onRestored);
        void finished.catch(reportFailure);
      }
      return result;
    });
  notices.offerUndo({
    ...(typeof message === "string" ? { title: message } : message),
    undo: retryableUndo(
      notices,
      async () => {
        try {
          if (isFinished()) return { status: "ok" };
          const restored = await (typeof completion === "object"
            ? completion.restore(wait)
            : wait(() => commands.undoLibraryChange(id)));
          if (isFinished()) return { status: "ok" };
          if (restored === undefined) {
            return { status: "refused" };
          }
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
      undefined,
      (run) => {
        if (finished === undefined) {
          withdrawRetry = notices.showUndoRetry(run, expire);
        }
      },
    ),
    commit: expire,
  });
}
