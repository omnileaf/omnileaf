export type SliderLayout = "panel" | "beside" | "above";

export interface SliderLayoutLook {
  readonly list: string;
  readonly row: string;
  readonly control: string | undefined;
}

const SLIDER_LAYOUTS = {
  panel: {
    list: "flex flex-col gap-md",
    row: "flex flex-col gap-sm",
    control: undefined,
  },
  beside: {
    list: "flex flex-col divide-y divide-border",
    row: "grid grid-cols-setting-grid items-center gap-x-md py-setting-grid-pad min-block-setting-grid-row",
    control: "inline-setting-control",
  },
  above: {
    list: "flex flex-col",
    row: "flex flex-col gap-sm py-setting-grid-pad",
    control: undefined,
  },
} as const satisfies Record<SliderLayout, SliderLayoutLook>;

export function sliderLayoutLook(layout: SliderLayout): SliderLayoutLook {
  return SLIDER_LAYOUTS[layout];
}
