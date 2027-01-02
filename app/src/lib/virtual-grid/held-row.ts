import { measurableScaleOf } from "#lib/page/shown-scale.ts";

import { scrollerOf } from "./scroller";

/** An item to hold in place, and how far below the top of the window its row, now `height` tall, is to stand. */
export interface HeldRow {
  readonly key: string;
  readonly topFor: (height: number) => number;
}

export interface View {
  readonly top: number;
  readonly bottom: number;
}

export interface HoldingRows {
  readonly held: () => HeldRow | undefined;
  readonly rowOf: (key: string) => Element | undefined;
  /** Draws the rows now in view and says whether that changed how they are laid out. */
  readonly redraw: () => Promise<boolean>;
}

const SCROLL_SLACK_PX = 1;
const MOST_CORRECTIONS = 4;
const PINNED: readonly string[] = ["sticky", "fixed"];

export function areaOf(scroller: Element): View {
  if (scroller === document.scrollingElement) {
    return { top: 0, bottom: window.innerHeight };
  }
  const { top, bottom } = scroller.getBoundingClientRect();
  return { top, bottom: Math.min(bottom, window.innerHeight) };
}

/** A panel pinned beside a list, or over a part of it, hides none of its rows. */
function spans(box: DOMRect, list: DOMRect): boolean {
  return (
    box.left <= list.left + SCROLL_SLACK_PX &&
    box.right >= list.right - SCROLL_SLACK_PX
  );
}

function isPinned(element: Element): boolean {
  const { position, visibility } = getComputedStyle(element);
  return PINNED.includes(position) && visibility !== "hidden";
}

/** What the reader sees of a list, below the bars pinned over its start, which are looked for beside `within` where nothing inside it is one. */
export function viewOver(
  list: HTMLElement,
  scroller: Element,
  within: HTMLElement = list,
): View {
  const area = areaOf(scroller);
  const box = list.getBoundingClientRect();
  const bars: DOMRect[] = [];
  for (
    let at: Element = within;
    at !== scroller && at.parentElement !== null;
    at = at.parentElement
  ) {
    for (const beside of at.parentElement.children) {
      if (beside !== at && isPinned(beside)) {
        bars.push(beside.getBoundingClientRect());
      }
    }
  }
  const top = bars
    .filter((bar) => spans(bar, box))
    .sort((one, other) => one.top - other.top)
    .reduce(
      (covered, bar) =>
        bar.top <= covered && bar.bottom > covered ? bar.bottom : covered,
      area.top,
    );
  return { top, bottom: area.bottom };
}

export function isIn(view: View, box: DOMRect): boolean {
  return box.bottom > view.top && box.top < view.bottom;
}

export function isMiddleIn(view: View, { top, bottom }: DOMRect): boolean {
  const middle = (top + bottom) / 2;
  return middle > view.top && middle < view.bottom;
}

function isWholeIn(view: View, box: DOMRect): boolean {
  return box.top >= view.top && box.bottom <= view.bottom;
}

/** Which of the rows in view the reader looks at: the first whole one, or the one reaching under the bars when none fits. */
export function lookedAt(view: View, boxes: readonly DOMRect[]): number {
  const whole = boxes.findIndex((box) => isWholeIn(view, box));
  return whole === -1 ? boxes.findIndex((box) => box.top < view.top) : whole;
}

function scrollToHold(
  scroller: Element,
  row: Element,
  { topFor }: HeldRow,
): boolean {
  const scale = measurableScaleOf(scroller);
  if (scale === undefined) {
    return false;
  }
  const { top, height } = row.getBoundingClientRect();
  const before = scroller.scrollTop;
  scroller.scrollTop = before + (top - topFor(height)) / scale;
  return Math.abs(scroller.scrollTop - before) >= SCROLL_SLACK_PX;
}

/** Scrolls until the held row stands where it is to stand, looking again after each scroll at which rows are drawn. */
export async function holdRow(
  list: HTMLElement,
  { held, rowOf, redraw }: HoldingRows,
): Promise<void> {
  const scroller = scrollerOf(list);
  let isRedrawn = false;
  for (let pass = 0; pass < MOST_CORRECTIONS; pass += 1) {
    const asked = held();
    const row = asked === undefined ? undefined : rowOf(asked.key);
    if (asked === undefined || row === undefined || !list.isConnected) {
      return;
    }
    if (!scrollToHold(scroller, row, asked) && !isRedrawn) {
      return;
    }
    isRedrawn = await redraw();
  }
}

/** Remembers which control inside a list has the focus, for moving its row can take that away. */
export class HeldFocus {
  #focused: HTMLElement | undefined;

  get isNoted(): boolean {
    return this.#focused !== undefined;
  }

  note(list: HTMLElement): void {
    const active = document.activeElement;
    this.#focused =
      active instanceof HTMLElement && list.contains(active)
        ? active
        : undefined;
  }

  /** WebKit scrolls to a focused element a moment later unless the focus comes before the scrolling. */
  giveBack(): void {
    const focused = this.#focused;
    this.#focused = undefined;
    if (
      focused?.isConnected === true &&
      (document.activeElement === document.body ||
        document.activeElement === null)
    ) {
      focused.focus({ preventScroll: true });
    }
  }
}
