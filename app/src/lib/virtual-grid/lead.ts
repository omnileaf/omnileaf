import type { Seen } from "./row-window";

/** How many rows past the screen are drawn on either side. */
export interface Lead {
  readonly above: number;
  readonly below: number;
}

export interface Moved {
  readonly from: Seen;
  readonly to: Seen;
  /** The rows already drawn past the screen before it moved, counted from where it is now. */
  readonly drawnPast: Lead;
  readonly rowSize: number;
}

const REST_ROWS = 2;
const FRAMES_AHEAD = 2;

export const LEAD_AT_REST: Lead = { above: REST_ROWS, below: REST_ROWS };

export function isRestingLead({ above, below }: Lead): boolean {
  return above === REST_ROWS && below === REST_ROWS;
}

/** Whether a list `size` px tall is further off the screen than any lead goes. */
export function isOutOfReach({ top, bottom }: Seen, size: number): boolean {
  const screen = bottom - top;
  return bottom + screen < 0 || top - screen > size;
}

/** Draws as far ahead as the page may get before the next rows are drawn, going by how far it came since the last ones, since the browser scrolls on by itself meanwhile. */
export function leadFor({ from, to, drawnPast, rowSize }: Moved): Lead {
  const moved = to.top - from.top;
  const screen = to.bottom - to.top;
  if (moved === 0 || rowSize <= 0 || screen <= 0) {
    return LEAD_AT_REST;
  }
  const mostRows = Math.max(REST_ROWS, Math.ceil(screen / rowSize));
  const reach =
    Math.abs(moved) > screen * FRAMES_AHEAD
      ? REST_ROWS
      : Math.ceil((Math.abs(moved) * FRAMES_AHEAD) / rowSize);
  const already = moved > 0 ? drawnPast.below : drawnPast.above;
  const ahead = Math.min(mostRows, Math.max(REST_ROWS, reach, already));
  return moved > 0
    ? { above: REST_ROWS, below: ahead }
    : { above: ahead, below: REST_ROWS };
}
