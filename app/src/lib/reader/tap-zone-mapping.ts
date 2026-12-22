import type { PageTurn } from "./reading-direction.svelte.ts";

export const TAP_ZONE_POSITIONS = ["left", "middle", "right"] as const;
export const TAP_ZONE_ACTIONS = ["previous", "controls", "next"] as const;

export type TapZonePosition = (typeof TAP_ZONE_POSITIONS)[number];
export type TapZoneAction = PageTurn | "controls";
export type TapZoneMapping = Readonly<Record<TapZonePosition, TapZoneAction>>;

export const RIGHT_HAND_ZONES: TapZoneMapping = {
  left: "previous",
  middle: "controls",
  right: "next",
};

export const LEFT_HAND_ZONES: TapZoneMapping = {
  left: "next",
  middle: "controls",
  right: "previous",
};

function isAction(value: unknown): value is TapZoneAction {
  return TAP_ZONE_ACTIONS.some((action) => action === value);
}

export function tapZoneMappingIn(value: unknown): TapZoneMapping | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("left" in value && "middle" in value && "right" in value)
  ) {
    return undefined;
  }
  const { left, middle, right } = value;
  if (
    isAction(left) &&
    isAction(middle) &&
    isAction(right) &&
    new Set([left, middle, right]).size === TAP_ZONE_ACTIONS.length
  ) {
    return { left, middle, right };
  }
  return undefined;
}

export function swapTapZone(
  mapping: TapZoneMapping,
  position: TapZonePosition,
  action: TapZoneAction,
): TapZoneMapping {
  const other = TAP_ZONE_POSITIONS.find((side) => mapping[side] === action);
  return other === undefined || other === position
    ? mapping
    : { ...mapping, [position]: action, [other]: mapping[position] };
}
