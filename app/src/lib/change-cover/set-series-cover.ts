import { reportFailure } from "#lib/errors/report-failure.ts";
import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { touchResponse } from "#lib/haptics/touch-response.ts";
import { commands } from "#lib/ipc/bindings.ts";
import { readerReturnsFor } from "#lib/navigation/reader-returns.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
import { m } from "#lib/paraglide/messages.js";
import type { SeriesId } from "#lib/series/series-id.ts";

import type { SetCover } from "./cover-change.svelte.ts";

/** Sets a series' cover at once, with an Undo to take it back where anything changed. */
export function setsSeriesCover(
  series: () => SeriesId | undefined,
  notices: Notices,
  onChanged: () => void = () => undefined,
): SetCover {
  const showChange = (): void => {
    readerReturnsFor(document).forgetFound();
    onChanged();
  };
  return async (cover) => {
    const respond = touchResponse();
    const id = series();
    if (id === undefined) {
      return "failed";
    }
    const changed = await commands.changeSeriesCover(
      id,
      cover === "original" ? { kind: "original" } : cover.choice,
    );
    if (changed.status === "error") {
      if (!isCoreFailure(changed.error)) {
        reportFailure(changed.error);
        return "failed";
      }
      return changed.error.code === "pickedPictureGone"
        ? "pictureGone"
        : "failed";
    }
    showChange();
    if (changed.data !== null) {
      respond("confirm");
      offerLibraryUndo(notices, m.cover_changed(), changed.data, showChange);
    }
    return "set";
  };
}
