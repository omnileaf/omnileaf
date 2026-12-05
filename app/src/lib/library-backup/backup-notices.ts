import { CircleCheck } from "@lucide/svelte";

import { failureNotice } from "#lib/notices/notice-failure.ts";
import type { Notice } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export function exportedNotice(): Notice {
  return {
    tone: "plain",
    icon: CircleCheck,
    title: m.library_backup_exported(),
  };
}

export function exportFailedNotice(): Notice {
  return failureNotice(m.library_backup_export_failed());
}

export function chooseFailedNotice(error: unknown): Notice {
  return failureNotice(
    error === "invalidBackup" || error === "tooLarge"
      ? m.library_backup_not_a_backup()
      : m.library_backup_restore_failed(),
  );
}

export function restoreFailedNotice(error: unknown): Notice {
  return failureNotice(
    error === "bookOpen"
      ? m.library_backup_book_open()
      : m.library_backup_restore_failed(),
  );
}
