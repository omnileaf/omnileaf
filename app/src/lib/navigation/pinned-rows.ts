import { shownScaleOf } from "#lib/page/shown-scale.ts";
import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

const INERT = "[inert]";

function isDrawn(row: Element): boolean {
  return (
    row.isConnected &&
    row.closest(INERT) === null &&
    row.getBoundingClientRect().height > 0
  );
}

/** Notes where the rows on the screen stand, and gives back what puts the first one still drawn there again, since WebKit moves what is on the screen when rows come above it. */
export function pinRows(list: Element, rows: string): () => void {
  const scroller = scrollerOf(list);
  const view = scroller.getBoundingClientRect();
  const noted = [...list.querySelectorAll(rows)]
    .filter(isDrawn)
    .map((row) => ({ row, box: row.getBoundingClientRect() }))
    .filter(({ box }) => box.top >= view.top && box.top < view.bottom)
    .map(({ row, box }) => ({ row, top: box.top }));
  return () => {
    const pinned = noted.find(({ row }) => isDrawn(row));
    if (pinned !== undefined) {
      const moved = pinned.row.getBoundingClientRect().top - pinned.top;
      scroller.scrollTop += moved / shownScaleOf(scroller);
    }
  };
}
