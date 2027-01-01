export interface ZoomRange {
  readonly least: number;
  readonly most: number;
}

/** How much of a pinch past a limit still shows, as a power of how far past it the fingers went. */
const GIVE = 0.35;
/** How much of the first pull past an edge the page follows. */
const FIRST_PULL = 0.55;

export function withinLimits(
  scale: number,
  { least, most }: ZoomRange,
): number {
  return Math.min(most, Math.max(least, scale));
}

/** The size a page shows when the fingers ask for `asked`, which gives way less and less past a limit. */
export function shownPastLimits(asked: number, range: ZoomRange): number {
  const limit = withinLimits(asked, range);
  return limit * (asked / limit) ** GIVE;
}

/** What the fingers asked for when a page is shown at `shown`, so a page caught past a limit goes on from there. */
export function askedPastLimits(shown: number, range: ZoomRange): number {
  const limit = withinLimits(shown, range);
  return limit * (shown / limit) ** (1 / GIVE);
}

/** The furthest a page follows a pull past its edge, as a share of the window, however far the finger goes. */
const FURTHEST_PULL = 0.4;

/** How far a page follows a pull of `pull` px past its edge in a window that long. */
export function shownPull(pull: number, window: number): number {
  const room = window * FURTHEST_PULL;
  const far = Math.abs(pull);
  return Math.sign(pull) * room * (1 - 1 / ((far * FIRST_PULL) / room + 1));
}

/** The pull that brought a page `shown` px past its edge. */
export function askedPull(shown: number, window: number): number {
  const room = window * FURTHEST_PULL;
  const far = Math.min(Math.abs(shown), room - 1);
  return (Math.sign(shown) * room * (1 / (1 - far / room) - 1)) / FIRST_PULL;
}
