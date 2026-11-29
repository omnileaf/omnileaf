import { CircleAlert } from "@lucide/svelte";

import type { Notices } from "./notices.ts";

export function noticeFailure(
  notices: Pick<Notices, "show">,
  title: string,
): void {
  notices.show({ tone: "warning", icon: CircleAlert, title });
}
