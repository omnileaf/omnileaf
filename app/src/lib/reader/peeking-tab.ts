import type { Attachment } from "svelte/attachments";

const LEAST_SHARE_SHOWN = 0.3;
const MOST_SHARE_SHOWN = 0.75;
const MOST_ROOM_PX = 24;
const ROUNDING_PX = 1;
const TAB_ROOM = "--tab-room";

/** The room to add at each side of every tab, so a row too short for its tabs ends partway through one and not between two. */
export function roomForPeek(
  tabWidths: readonly number[],
  rowWidth: number,
): number {
  const needed = tabWidths.reduce((sum, width) => sum + width, 0);
  if (needed <= rowWidth + ROUNDING_PX) {
    return 0;
  }
  for (let room = 0; room <= MOST_ROOM_PX; room += 1) {
    let start = 0;
    for (const width of tabWidths) {
      const roomy = width + 2 * room;
      const share = (rowWidth - start) / roomy;
      if (share >= LEAST_SHARE_SHOWN && share <= MOST_SHARE_SHOWN) {
        return room;
      }
      start += roomy;
    }
  }
  return 0;
}

/** Sets `--tab-room` on a row of tabs that scrolls sideways, again whenever the row or a tab changes width. */
export const peeksAtNextTab: Attachment<HTMLElement> = (row) => {
  const measure = (): void => {
    row.style.removeProperty(TAB_ROOM);
    const widths = Array.from(
      row.children,
      (tab) => tab.getBoundingClientRect().width,
    );
    const room = roomForPeek(widths, row.clientWidth);
    row.style.setProperty(TAB_ROOM, `${String(room)}px`);
  };
  const resizes = new ResizeObserver(measure);
  resizes.observe(row);
  for (const tab of row.children) {
    resizes.observe(tab);
  }
  return () => {
    resizes.disconnect();
  };
};
