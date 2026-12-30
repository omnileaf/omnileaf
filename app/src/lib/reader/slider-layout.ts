import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";

import { SETTING_LABEL, SHEET_ROW, SHEET_ROW_LABEL } from "./sheet-row-look.ts";

export type SliderLayout = "panel" | "card" | "beside" | "above" | "atRowEnd";

export interface SliderLayoutLook {
  readonly list: string;
  readonly row: string;
  readonly control: string | undefined;
  readonly label: string;
}

/** Makes every slider's name as wide as the longest of them, so that all sliders of a list move below their names together. */
const AS_WIDE_AS_LONGEST_NAME =
  "after:block after:overflow-hidden after:block-none after:invisible measured-lines";

const SLIDER_LAYOUTS = {
  panel: {
    list: "flex flex-col gap-md",
    row: "flex flex-col gap-sm",
    control: undefined,
    label: SETTING_LABEL,
  },
  card: {
    list: "flex flex-col gap-lg",
    row: "flex flex-col gap-xs",
    control: undefined,
    label: ROW_SUBTITLE_TYPE,
  },
  beside: {
    list: "flex flex-col divide-y divide-border",
    row: "flex flex-wrap items-center gap-x-md gap-y-sm py-setting-grid-pad min-block-setting-grid-row",
    control: "ms-auto flex-none inline-setting-control max-inline-full",
    label: `flex-1 min-inline-min ${SETTING_LABEL} ${AS_WIDE_AS_LONGEST_NAME}`,
  },
  above: {
    list: "flex flex-col",
    row: "flex flex-col gap-sm py-setting-grid-pad",
    control: undefined,
    label: FILTER_SETTING_LABEL_TYPE,
  },
  atRowEnd: {
    list: "flex flex-col",
    row: SHEET_ROW,
    control:
      "ms-auto flex-1 basis-sheet-slider-room max-inline-sheet-slider ios:basis-sheet-choice",
    label: `${SHEET_ROW_LABEL} ${AS_WIDE_AS_LONGEST_NAME} after:whitespace-pre`,
  },
} as const satisfies Record<SliderLayout, SliderLayoutLook>;

export function sliderLayoutLook(layout: SliderLayout): SliderLayoutLook {
  return SLIDER_LAYOUTS[layout];
}
