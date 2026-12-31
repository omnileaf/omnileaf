import { unitList } from "#lib/language/unit-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

import { languageNameOf } from "./language-name.ts";

const PERCENT = 100;

export interface CoverTileWords {
  readonly title: string;
  readonly language: string | undefined;
  readonly countLine: string;
  readonly unreadCount: number;
  readonly isMarkedDownloaded?: boolean;
  readonly readShare: number | undefined;
}

export function coverTileName({
  title,
  language,
  countLine,
  unreadCount,
  isMarkedDownloaded = false,
  readShare,
}: CoverTileWords): string {
  const share = new Intl.NumberFormat(getLocale(), { style: "percent" });
  return unitList().format([
    title,
    ...(language === undefined ? [] : [languageNameOf(language)]),
    countLine,
    ...(unreadCount > 0
      ? [m.library_unread_count({ count: unreadCount })]
      : []),
    ...(isMarkedDownloaded ? [m.library_downloaded_chapters()] : []),
    ...(readShare === undefined
      ? []
      : [m.library_read_share({ share: share.format(readShare / PERCENT) })]),
  ]);
}
