import { events } from "#lib/ipc/bindings.ts";
import { listenFor } from "#lib/ipc/listen-for.ts";
import { failureNotice, MAY_LAPSE } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

/** Says that a folder picked after the app stopped waiting for one came to nothing, whichever screen asked for it. */
export function tellFoldersPickedTooLate(
  notices: Pick<Notices, "show">,
  onListenFailed: (error: unknown) => void,
): () => void {
  return listenFor(
    (handler) => events.folderPickedTooLate.listen(handler),
    () => {
      notices.show(failureNotice(m.folder_picked_too_late(), MAY_LAPSE));
    },
    onListenFailed,
  );
}
