/** What holds the pages to choose from. */
export type CoverPagesPlace =
  "phone" | "phoneOnItsSide" | "tablet" | "besideBooks";

export const COVER_PAGES_LOOK = {
  phone: "grid-cols-3 gap-x-sm gap-y-lg px-lg pbs-sm",
  phoneOnItsSide: "grid-cols-cover-pages gap-x-sm gap-y-lg px-lg pbs-sm",
  tablet: "grid-cols-cover-pages-tablet gap-xl px-cover-pages-inline pbs-sm",
  besideBooks:
    "grid-cols-cover-pages-tablet gap-x-lg gap-y-xl ps-xl pe-2xl pbs-sm",
} satisfies Record<CoverPagesPlace, string>;

export interface CoverPlacerLook {
  readonly root: string;
  readonly words: string;
  readonly stage: string;
  readonly frame: string;
  readonly sides: string;
  readonly zoom: string;
  readonly actions: string;
}

const UPRIGHT: CoverPlacerLook = {
  root: "flex flex-1 flex-col ps-safe-start",
  words:
    "flex-none px-lg text-center text-native-row-subtitle leading-native-row-subtitle tracking-native-row-subtitle text-muted",
  stage: "mbs-md min-block-panel-least flex-1",
  frame: "block-cover-frame",
  sides: "flex flex-none justify-center px-lg pbs-sm",
  zoom: "flex flex-none items-center gap-xs px-md pbs-sm",
  actions:
    "flex flex-none flex-col gap-xs px-lg pbs-md pbe-native-sheet-foot-bottom",
};

/** A window this low has more room beside the picture than above and below it, so the words and buttons stand there and the picture reaches the edge behind the camera. */
const ON_ITS_SIDE: CoverPlacerLook = {
  ...UPRIGHT,
  root: "grid flex-1 grid-cols-[minmax(0,1fr)_var(--spacing-cover-side)] grid-rows-[auto_minmax(0,1fr)_auto]",
  words: `${UPRIGHT.words} col-start-2 row-start-1`,
  stage: "col-start-1 row-span-3 row-start-1 min-block-panel-least",
  frame: "block-cover-frame-side",
  zoom: `${UPRIGHT.zoom} col-start-2 row-start-2 self-center`,
  actions: `${UPRIGHT.actions} col-start-2 row-start-3`,
};

/** A tablet keeps the buttons together in the middle, under a picture as wide as the window. */
const TABLET_COLUMN = "mx-auto inline-full max-inline-panel-actions";

const TABLET: CoverPlacerLook = {
  ...UPRIGHT,
  zoom: `${UPRIGHT.zoom} ${TABLET_COLUMN}`,
  actions: `${UPRIGHT.actions} ${TABLET_COLUMN}`,
};

const COVER_PLACER_LOOKS = {
  phone: UPRIGHT,
  phoneOnItsSide: ON_ITS_SIDE,
  tablet: TABLET,
} satisfies Record<CoverWindow, CoverPlacerLook>;

export type CoverWindow = "phone" | "phoneOnItsSide" | "tablet";

export function coverPlacerLook(window: CoverWindow): CoverPlacerLook {
  return COVER_PLACER_LOOKS[window];
}
