import {
  CONTENT_DIALOG_PAGE,
  CONTENT_DIALOG_PANEL,
} from "#lib/components/ui/dialog/alert-look.ts";

export interface PanelExportLook {
  readonly isPage: boolean;
  readonly surface: string;
  readonly bar: string;
  readonly words: string;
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
  choices: "",
  actions: "flex-none flex-wrap justify-end gap-sm",
  picture: "flex-none block-reader-crop",
  measured: "",
  pictureRoom: "var(--spacing-reader-crop)",
  outline: "outline-on-accent",
  corner: "rounded-control border-2 border-foreground bg-background",
};

const PAGE: PanelExportLook = {
  isPage: true,
  surface: CONTENT_DIALOG_PAGE,
  bar: "",
  words: "flex-none px-lg pbe-md",
  choices: "px-lg pbe-md",
  actions:
    "mx-auto flex-none flex-col gap-xs px-lg pbs-lg pbe-native-sheet-foot-bottom inline-full medium:max-inline-panel-actions",
  picture: "mx-lg flex-1 min-block-reader-crop",
  measured: "@container-size",
  pictureRoom: "100cqb",
  outline: "outline-accent",
  corner: "rounded-android-xs bg-accent",
};

/** A window this low has more room beside the picture than above and below it, so the words and buttons stand there. */
const PAGE_ON_ITS_SIDE: PanelExportLook = {
  ...PAGE,
  surface: `${CONTENT_DIALOG_PAGE} grid grid-cols-[minmax(0,1fr)_var(--spacing-panel-side)] grid-rows-[auto_auto_auto_minmax(0,1fr)_auto]`,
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
}: {
  readonly isOn: boolean;
  readonly isOnItsSide: boolean;
}): PanelExportLook {
  if (isOnItsSide) {
    return PAGE_ON_ITS_SIDE;
  }
  return isOn ? PAGE : DIALOG;
}
