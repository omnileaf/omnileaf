import type { commands } from "#lib/ipc/bindings.ts";
import { MAY_LAPSE, noticeIfFailed } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";

export async function openSettingsOrWarn(
  open: typeof commands.openSystemSettings,
  notices: Pick<Notices, "show">,
  failedTitle: string,
): Promise<void> {
  noticeIfFailed(notices, await open(), failedTitle, MAY_LAPSE);
}
