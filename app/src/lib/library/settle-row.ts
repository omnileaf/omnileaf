const MOVE_DURATION = "--transition-duration-move";
const MOVE_EASING = "--ease-emphasized";
const MS_PER_SECOND = 1000;

export interface Pose {
  readonly centreY: number;
  readonly scale: string;
  readonly shadow: string;
  readonly paddingStart: string;
  readonly paddingEnd: string;
}

export function durationMs(duration: string): number {
  const value = Number.parseFloat(duration);
  if (Number.isNaN(value)) {
    return 0;
  }
  return duration.trim().endsWith("ms") ? value : value * MS_PER_SECOND;
}

export function poseOf(row: HTMLElement): Pose {
  const { top, height } = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  return {
    centreY: top + height / 2,
    scale: style.scale,
    shadow: style.boxShadow,
    paddingStart: style.paddingInlineStart,
    paddingEnd: style.paddingInlineEnd,
  };
}

export function settleRow(
  row: HTMLElement,
  lifted: Pose,
): Animation | undefined {
  const rest = poseOf(row);
  const distance = lifted.centreY - rest.centreY;
  const style = getComputedStyle(row);
  const duration = durationMs(style.getPropertyValue(MOVE_DURATION));
  if (
    duration === 0 ||
    (distance === 0 &&
      lifted.scale === rest.scale &&
      lifted.shadow === rest.shadow &&
      lifted.paddingStart === rest.paddingStart &&
      lifted.paddingEnd === rest.paddingEnd)
  ) {
    return undefined;
  }
  return row.animate(
    [
      {
        translate: `0 ${String(distance)}px`,
        scale: lifted.scale,
        boxShadow: lifted.shadow,
        paddingInlineStart: lifted.paddingStart,
        paddingInlineEnd: lifted.paddingEnd,
      },
      {
        translate: "0 0",
        scale: rest.scale,
        boxShadow: rest.shadow,
        paddingInlineStart: rest.paddingStart,
        paddingInlineEnd: rest.paddingEnd,
      },
    ],
    { duration, easing: style.getPropertyValue(MOVE_EASING).trim() },
  );
}
