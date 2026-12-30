import { BookmarkX } from "@lucide/svelte";

import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export function sayBookmarkFailed(notices: Pick<Notices, "show">): void {
  notices.show({
    tone: "warning",
    icon: BookmarkX,
    title: m.series_bookmark_failed(),
    body: m.series_bookmark_failed_body(),
    mayLapse: true,
  });
}
