import {
  CONTENT_DIALOG_PAGE,
  CONTENT_DIALOG_PANEL,
} from "#lib/components/ui/dialog/alert-look.ts";

export interface PanelExportLook {
  readonly isPage: boolean;
  readonly surface: string;
  readonly bar: string;
  readonly words: string;
  /** Lets the instructions give way to the buttons, where a message is shown whole. */
  readonly instructions: string;
  readonly choices: string;
  readonly actions: string;
  readonly picture: string;
  /** Lets the page being cropped measure its room, and stays off the finished crop, since Chromium 113 stops drawing an image when the size container around it changes. */
  readonly measured: string;
  readonly pictureRoom: string;
  readonly outline: string;
  readonly corner: string;
}

const DIALOG: PanelExportLook = {
  isPage: false,
  surface: `${CONTENT_DIALOG_PANEL} overflow-y-auto`,
  bar: "",
  words: "flex-none min-block-touch-target",
  instructions: "",
  choices: "",
  actions: "flex-none flex-wrap justify-end gap-sm",
  picture: "flex-none block-reader-crop",
  measured: "",
  pictureRoom: "var(--spacing-reader-crop)",
  outline: "outline-on-accent",
  corner: "rounded-control border-2 border-foreground bg-background",
};

/** On its side the words and buttons stand beside the picture as on an Android phone, in a column narrow enough to leave the smallest iPhone's picture its full height. */
const IPHONE_DIALOG: PanelExportLook = {
  ...DIALOG,
  surface: `${DIALOG.surface} iphone-side:grid iphone-side:grid-cols-panel-beside-buttons iphone-side:gap-x-lg iphone-side:gap-y-sm iphone-side:py-md iphone-side:mbs-panel-beside-buttons-top iphone-side:mbe-panel-beside-buttons-bottom iphone-side:block-auto iphone-side:max-block-full iphone-side:inline-panel-beside-buttons iphone-side:max-inline-full`,
  bar: "iphone-side:col-start-2",
  words: `${DIALOG.words} iphone-side:col-start-2 iphone-side:row-start-3 iphone-side:min-block-auto`,
  instructions: "iphone-side:overflow-y-auto",
  choices:
    "iphone-side:col-start-2 iphone-side:row-start-2 iphone-side:overflow-y-auto",
  actions: `${DIALOG.actions} iphone-side:col-start-2 iphone-side:row-start-4 iphone-side:flex-col-reverse iphone-side:flex-nowrap iphone-side:*:inline-full iphone-side:*:min-block-touch-button`,
  picture:
    "block-reader-crop min-block-panel-least [--panel-picture-room:100cqb] iphone-side:sticky iphone-side:inset-bs-none iphone-side:col-start-1 iphone-side:row-span-4 iphone-side:row-start-1 iphone-side:block-full iphone-side:max-block-panel-beside-buttons-block iphone-side:[--panel-picture-room:calc(100cqb+var(--spacing-xl))]",
  measured: "@container-size",
  pictureRoom: "var(--panel-picture-room)",
};

const PAGE: PanelExportLook = {
  isPage: true,
  surface: `${CONTENT_DIALOG_PAGE} scroll-pbe-safe-bottom`,
  bar: "",
  words: "flex-none px-lg pbe-md",
  instructions: "",
  choices: "px-lg pbe-md",
  actions:
    "mx-auto flex-none flex-col gap-xs px-lg pbs-lg pbe-native-sheet-foot-bottom inline-full medium:max-inline-panel-actions",
  picture: "mx-lg flex-1 min-block-panel-least",
  measured: "@container-size",
  pictureRoom: "100cqb",
  outline: "outline-accent",
  corner: "rounded-android-xs bg-accent",
};

/** A window this low has more room beside the picture than above and below it, so the words and buttons stand there. */
const PAGE_ON_ITS_SIDE: PanelExportLook = {
  ...PAGE,
  surface: `${PAGE.surface} grid grid-cols-[minmax(0,1fr)_var(--spacing-panel-side)] grid-rows-[auto_auto_auto_minmax(0,1fr)_auto]`,
  bar: "col-span-full",
  words: "col-start-2 row-start-2 pe-lg pbe-md",
  choices: "col-start-2 row-start-3 pe-lg pbe-md",
  actions:
    "col-start-2 row-start-5 flex-col gap-xs pe-lg pbe-native-sheet-foot-bottom",
  picture: "col-start-1 row-start-2 row-end-6 mx-lg mbe-safe-bottom",
};

export function panelExportLook({
  isOn,
  isOnItsSide,
  isApple,
}: {
  readonly isOn: boolean;
  readonly isOnItsSide: boolean;
  readonly isApple: boolean;
}): PanelExportLook {
  if (isOnItsSide) {
    return PAGE_ON_ITS_SIDE;
  }
  if (isOn) {
    return PAGE;
  }
  return isApple ? IPHONE_DIALOG : DIALOG;
}
