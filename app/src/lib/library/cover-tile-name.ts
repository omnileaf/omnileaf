import { unitList } from "#lib/language/unit-list.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

const PERCENT = 100;

export interface CoverTileWords {
  readonly title: string;
  readonly countLine: string;
  readonly unreadCount: number;
  readonly readShare: number | undefined;
}

export function coverTileName({
  title,
  countLine,
  unreadCount,
  readShare,
}: CoverTileWords): string {
  const share = new Intl.NumberFormat(getLocale(), { style: "percent" });
  return unitList().format([
    title,
    countLine,
    ...(unreadCount > 0
      ? [m.library_unread_count({ count: unreadCount })]
      : []),
    ...(readShare === undefined
      ? []
      : [m.library_read_share({ share: share.format(readShare / PERCENT) })]),
  ]);
}
