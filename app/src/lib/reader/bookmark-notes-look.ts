import type {
  ButtonLook,
  ButtonVariant,
} from "#lib/components/ui/button/looks.ts";
import {
  ROW_SUBTITLE_TYPE,
  ROW_TITLE_TYPE,
} from "#lib/components/ui/item/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf, type PhonePlatform } from "#lib/page/platform.ts";

import {
  IPHONE_SHEET_CARD,
  IPHONE_SHEET_HEADING,
} from "./iphone-sheet-look.ts";
import { SHEET_ROW } from "./sheet-row-look.ts";

interface TextButton {
  readonly look?: ButtonLook;
  readonly variant?: ButtonVariant;
}

export interface BookmarkNotesLook {
  readonly pane: string;
  readonly form: string;
  readonly label: string;
  readonly isHeadedByPage: boolean;
  readonly field: string;
  readonly countsLastLetters: number;
  readonly saveVariant: ButtonVariant;
  readonly save: string;
  readonly textButton: TextButton;
  readonly heading: string;
  readonly empty: string;
  readonly list: string;
  readonly row: string;
  readonly showsPictures: boolean;
  readonly page: string;
  readonly note: string;
}

const TODAYS_LOOK: BookmarkNotesLook = {
  pane: "flex flex-col gap-lg",
  form: "flex flex-col gap-sm min-inline-none",
  label: "text-label font-semibold",
  isHeadedByPage: false,
  field: "",
  countsLastLetters: Number.POSITIVE_INFINITY,
  saveVariant: "secondary",
  save: "",
  textButton: { look: "quiet" },
  heading: "text-label font-semibold",
  empty: "",
  list: "divide-y divide-border",
  row: "flex items-start gap-sm",
  showsPictures: false,
  page: "font-medium",
  note: "text-caption",
};

const ANDROID_PHONE_LOOK: BookmarkNotesLook = {
  pane: "flex flex-col",
  form: "flex flex-col gap-md py-md min-inline-none",
  label: "flex items-center gap-sm text-body font-medium tracking-normal",
  isHeadedByPage: true,
  field:
    "rounded-card border-native-button-outline-edge bg-android-container-highest p-md tracking-normal min-block-sheet-note",
  countsLastLetters: 50,
  saveVariant: "primary",
  save: "flex-1",
  textButton: { variant: "plain" },
  heading: "py-sm text-body font-medium tracking-normal text-accent",
  empty: "",
  list: "flex flex-col",
  row: `${SHEET_ROW} flex-nowrap`,
  showsPictures: true,
  page: "text-body tracking-normal",
  note: "text-detail tracking-normal",
};

const IPHONE_LOOK: BookmarkNotesLook = {
  ...TODAYS_LOOK,
  pane: "flex flex-col",
  form: "mbe-xl flex flex-col gap-sm rounded-native-group bg-native-group p-list-row min-inline-none",
  label: ROW_TITLE_TYPE,
  saveVariant: "primary",
  save: "flex-1",
  heading: IPHONE_SHEET_HEADING,
  empty: "px-list-row",
  list: IPHONE_SHEET_CARD,
  row: "flex items-center gap-sm border-bs border-native-row-rule ps-list-row",
  page: ROW_TITLE_TYPE,
  note: ROW_SUBTITLE_TYPE,
};

export const IPAD_NOTES_LOOK: BookmarkNotesLook = {
  ...IPHONE_LOOK,
  saveVariant: "secondary",
  save: "",
};

const PHONE_LOOKS: Readonly<Record<PhonePlatform, BookmarkNotesLook>> = {
  android: ANDROID_PHONE_LOOK,
  ios: IPHONE_LOOK,
};

export function bookmarkNotesLook(
  platform: Platform,
  width: WidthClass,
): BookmarkNotesLook {
  const phone = phoneOf(platform, width);
  return phone === undefined ? TODAYS_LOOK : PHONE_LOOKS[phone];
}
