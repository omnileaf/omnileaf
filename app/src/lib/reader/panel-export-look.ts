import {
  CONTENT_DIALOG_PAGE,
  CONTENT_DIALOG_PANEL,
} from "#lib/components/ui/dialog/alert-look.ts";
import type { ButtonSize } from "#lib/components/ui/button/looks.ts";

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
  /** Sets the finished crop further in than the page it came from, whose corners need the room. */
  readonly finished: string;
  readonly pictureRoom: string;
  readonly outline: string;
  readonly corner: string;
  readonly shareButton: ButtonSize;
  /** Left out where a button's own size for its icon is right. */
  readonly iconSize?: number;
}

const DIALOG: PanelExportLook = {
  isPage: false,
  surface: `${CONTENT_DIALOG_PANEL} overflow-y-auto`,
  bar: "",
  words: "flex-none text-small min-block-touch-target",
  choices: "",
  actions: "flex-none flex-wrap justify-end gap-sm",
  picture: "flex-none block-reader-crop",
  measured: "",
  finished: "",
  pictureRoom: "var(--spacing-reader-crop)",
  outline: "outline-on-accent",
  corner: "rounded-control border-2 border-foreground bg-background",
  shareButton: "regular",
};

const PAGE: PanelExportLook = {
  isPage: true,
  surface: `${CONTENT_DIALOG_PAGE} scroll-pbe-safe-bottom`,
  bar: "",
  words: "flex-none px-lg pbe-md text-small",
  choices: "px-lg pbe-md",
  actions:
    "mx-auto flex-none flex-col gap-xs px-lg pbs-lg pbe-native-sheet-foot-bottom inline-full medium:max-inline-panel-actions",
  picture: "mx-lg flex-1 min-block-panel-least",
  measured: "@container-size",
  finished: "",
  pictureRoom: "100cqb",
  outline: "outline-accent",
  corner: "rounded-android-xs bg-accent",
  shareButton: "regular",
};

/** A window this low has more room beside the picture than above and below it, so the words and buttons stand there. */
const PAGE_ON_ITS_SIDE: PanelExportLook = {
  ...PAGE,
  surface: `${PAGE.surface} grid grid-cols-[minmax(0,1fr)_var(--spacing-panel-side)] grid-rows-[auto_auto_auto_minmax(0,1fr)_auto]`,
  bar: "col-span-full",
  words: "col-start-2 row-start-2 pe-lg pbe-md text-small",
  choices: "col-start-2 row-start-3 pe-lg pbe-md",
  actions:
    "col-start-2 row-start-5 flex-col gap-xs pe-lg pbe-native-sheet-foot-bottom",
  picture: "col-start-1 row-start-2 row-end-6 mx-lg mbe-safe-bottom",
};

const APPLE_WORDS = "text-center text-native-row-subtitle";
const APPLE_PICTURE = "mx-panel-inline";

const APPLE = {
  finished: "px-panel-finished-inline",
  shareButton: "large",
  iconSize: 20,
} satisfies Partial<PanelExportLook>;

const APPLE_PAGE: PanelExportLook = {
  ...PAGE,
  ...APPLE,
  words: `flex-none px-lg pbs-md ${APPLE_WORDS}`,
  choices: "justify-center px-lg pbs-md",
  actions:
    "mx-auto flex-none flex-col gap-xs px-lg pbe-panel-page-foot inline-full max-inline-panel-actions",
  picture: `${APPLE_PICTURE} my-lg flex-1 min-block-panel-least`,
};

const APPLE_PAGE_ON_ITS_SIDE: PanelExportLook = {
  ...PAGE_ON_ITS_SIDE,
  ...APPLE,
  words: `col-start-2 row-start-2 pe-lg pbe-md ${APPLE_WORDS}`,
  actions: "col-start-2 row-start-5 flex-col gap-xs pe-lg pbe-panel-page-foot",
  picture: `col-start-1 row-start-2 row-end-6 ${APPLE_PICTURE} mbe-panel-page-foot`,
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
    return isApple ? APPLE_PAGE_ON_ITS_SIDE : PAGE_ON_ITS_SIDE;
  }
  if (isOn) {
    return isApple ? APPLE_PAGE : PAGE;
  }
  return DIALOG;
}
