import { laysOutAgain } from "#lib/notices/lays-out-again.ts";

const ROOMIER_FITS = ["data-crowded", "data-stacked"] as const;

const ROUNDING_PX = 0.5;

function drawnWidth(element: Element): number {
  return element.getBoundingClientRect().width;
}

function overflows(head: HTMLElement): boolean {
  const { columnGap, paddingInlineStart, paddingInlineEnd } =
    getComputedStyle(head);
  const parts = [...head.children].map(drawnWidth).filter((width) => width > 0);
  const spaces =
    Number.parseFloat(paddingInlineStart) +
    Number.parseFloat(paddingInlineEnd) +
    (parts.length - 1) * Number.parseFloat(columnGap);
  const zoom = drawnWidth(head) / head.offsetWidth;
  const needed = parts.reduce((total, width) => total + width, spaces * zoom);
  return needed > drawnWidth(head) + ROUNDING_PX;
}

function fitTitle(head: HTMLElement): void {
  for (const fit of ROOMIER_FITS) {
    head.removeAttribute(fit);
  }
  for (const fit of ROOMIER_FITS) {
    if (!overflows(head)) {
      return;
    }
    head.setAttribute(fit, "");
  }
}

/** Gives a sheet's title the hidden button's room where its longest word needs it, then a line of its own under the buttons. */
export const fitsSheetTitle = laysOutAgain(fitTitle);

export const SHEET_HEAD =
  "group/sheet-head items-center gap-sm data-stacked:flex data-stacked:flex-wrap data-stacked:justify-between";

export const BALANCING_BUTTON =
  "invisible shrink-0 group-data-crowded/sheet-head:hidden";

export const CROWDED_TITLE =
  "group-data-stacked/sheet-head:order-last group-data-stacked/sheet-head:basis-full group-data-stacked/sheet-head:min-inline-none";
