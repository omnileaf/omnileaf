import { CircleAlert } from "@lucide/svelte";

import type { Notice, Notices } from "./notices.ts";

export function failureNotice(title: string): Notice {
  return { tone: "warning", icon: CircleAlert, title };
}

export function noticeFailure(
  notices: Pick<Notices, "show">,
  title: string,
): void {
  notices.show(failureNotice(title));
}
