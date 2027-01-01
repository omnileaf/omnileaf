import type { Platform } from "#lib/ipc/bindings.ts";

const PLATFORMS_WITHOUT_DOWNLOADED_MARKS: readonly Platform[] = ["ios"];

export function marksDownloadsOn(platform: Platform): boolean {
  return !PLATFORMS_WITHOUT_DOWNLOADED_MARKS.includes(platform);
}
