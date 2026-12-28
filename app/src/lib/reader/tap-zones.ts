import type { Platform } from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import { phoneOf } from "#lib/page/platform.ts";

import type { TapZones } from "./reader-settings.svelte.ts";
import type { PageTurn } from "./reading-direction.svelte.ts";

import {
  LEFT_HAND_ZONES,
  RIGHT_HAND_ZONES,
  TAP_ZONE_POSITIONS,
  type TapZoneMapping,
} from "./tap-zone-mapping.ts";

export type TapZone =
  | {
      readonly kind: "turn";
      readonly turn: PageTurn;
      readonly place: string;
      readonly cursor: string;
    }
  | { readonly kind: "controls"; readonly place?: string };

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

const COLUMN_CURSORS = {
  left: "cursor-w-resize",
  middle: "",
  right: "cursor-e-resize",
} as const;

export function fixedTapZones(
  zones: TapZones,
  custom: TapZoneMapping,
): TapZoneMapping | undefined {
  switch (zones) {
    case "leftHand":
      return LEFT_HAND_ZONES;
    case "rightHand":
      return RIGHT_HAND_ZONES;
    case "custom":
      return custom;
    default:
      return undefined;
  }
}

export function tapZonesFor(
  zones: TapZones | TapZoneMapping,
  sides: PageSides,
  bottom: LShapeBottom,
): readonly TapZone[] {
  if (typeof zones !== "string") {
    return TAP_ZONE_POSITIONS.map((position): TapZone => {
      const action = zones[position];
      const place = "flex-1 min-inline-none";
      return action === "controls"
        ? { kind: "controls", place }
        : {
            kind: "turn",
            turn: action,
            place,
            cursor: COLUMN_CURSORS[position],
          };
    });
  }
  switch (zones) {
    case "leftHand":
    case "rightHand":
    case "custom":
      return tapZonesFor(
        fixedTapZones(zones, RIGHT_HAND_ZONES) ?? RIGHT_HAND_ZONES,
        sides,
        bottom,
      );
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
