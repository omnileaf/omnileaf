import { MAY_LAPSE, noticeFailure } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export function sayMarkFailed(notices: Pick<Notices, "show">): void {
  noticeFailure(notices, m.series_mark_failed(), MAY_LAPSE);
}

export function sayUndoOfMarkFailed(notices: Pick<Notices, "show">): void {
  noticeFailure(notices, m.series_mark_failed());
}
