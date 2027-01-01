import { PLATED_LIST } from "#lib/page/plates.ts";
import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
import {
  FLUSH_LIST,
  FLUSH_LIST_HEADING,
} from "#lib/settings/android-flush-look.ts";

export type ReportRowsLook = "flush" | "card";

export const TILE_ICON_SIZE = 16;

export const ICON_TILE =
  "flex shrink-0 items-center justify-center rounded-tile border border-border bg-card linux:bg-chip block-entry-tile inline-entry-tile";

export const REPORT_LISTS = {
  flush: FLUSH_LIST,
  card: `flex flex-col rounded-card ${PLATED_LIST}`,
} satisfies Record<ReportRowsLook, string>;

export const REPORT_HEADINGS = {
  flush: FLUSH_LIST_HEADING,
  card: "mbe-ways-heading-gap text-small font-semibold ios-grouped:mbe-sm ios-grouped:px-lg ios-grouped:text-native-row-title/native-row-title ios-grouped:font-native-tile-title ios-grouped:tracking-native-row-title ios-grouped:text-muted",
} satisfies Record<ReportRowsLook, string>;

export class CurrentReportRowsLook {
  readonly #android = androidListLook();

  get current(): ReportRowsLook {
    return this.#android.isOn ? "flush" : "card";
  }
}
