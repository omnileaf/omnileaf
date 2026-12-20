import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import type { TapZones } from "./reader-settings.svelte.ts";
import type { PageTurn } from "./reading-direction.svelte.ts";

export type TapZone =
  | {
      readonly kind: "turn";
      readonly turn: PageTurn;
      readonly place: string;
      readonly cursor: string;
    }
  | { readonly kind: "controls" };

export interface PageSides {
  readonly left: PageTurn;
  readonly right: PageTurn;
}

export type LShapeBottom = "acrossTheWidth" | "underTheMiddle";

export const L_SHAPE_GRIDS = {
  acrossTheWidth: "grid grid-l-zones",
  underTheMiddle: "grid grid-l-zones-under-the-middle",
} as const satisfies Record<LShapeBottom, string>;

const CONTROLS: TapZone = { kind: "controls" };
export const EDGE_COLUMN = "shrink-0 inline-3/10 expanded:inline-1/3";
const SIDE_SPANS = {
  acrossTheWidth: "",
  underTheMiddle: "row-span-2",
} as const satisfies Record<LShapeBottom, string>;
const BOTTOM_SPANS = {
  acrossTheWidth: "col-span-3",
  underTheMiddle: "",
} as const satisfies Record<LShapeBottom, string>;

export function lShapeBottomFor(
  platform: Platform,
  width: WidthClass,
): LShapeBottom {
  return phoneOf(platform, width) === "android"
    ? "underTheMiddle"
    : "acrossTheWidth";
}

export function tapZonesFor(
  zones: TapZones,
  sides: PageSides,
  bottom: LShapeBottom,
): readonly TapZone[] {
  switch (zones) {
    case "off":
      return [CONTROLS];
    case "lShape":
      return [
        {
          kind: "turn",
          turn: "previous",
          place: "col-span-3",
          cursor: "cursor-n-resize",
        },
        {
          kind: "turn",
          turn: sides.left,
          place: SIDE_SPANS[bottom],
          cursor: "cursor-w-resize",
        },
        CONTROLS,
        {
          kind: "turn",
          turn: sides.right,
          place: SIDE_SPANS[bottom],
          cursor: "cursor-e-resize",
        },
        {
          kind: "turn",
          turn: "next",
          place: BOTTOM_SPANS[bottom],
          cursor: "cursor-s-resize",
        },
      ];
    case "edges":
      return [
        {
          kind: "turn",
          turn: sides.left,
          place: EDGE_COLUMN,
          cursor: "cursor-w-resize",
        },
        CONTROLS,
        {
          kind: "turn",
          turn: sides.right,
          place: EDGE_COLUMN,
          cursor: "cursor-e-resize",
        },
      ];
  }
}
