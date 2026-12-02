import { TriangleAlert } from "@lucide/svelte";

import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export function sayMarkFailed(notices: Pick<Notices, "show">): void {
  notices.show({
    tone: "warning",
    icon: TriangleAlert,
    title: m.series_mark_failed(),
  });
}
