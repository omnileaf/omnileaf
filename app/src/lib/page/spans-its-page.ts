import type { Attachment } from "svelte/attachments";

function spanOf(page: HTMLElement): { left: string; right: string } {
  const before = page.offsetLeft;
  const after = window.innerWidth - before - page.offsetWidth;
  return before <= 0 && after <= 0
    ? { left: "", right: "" }
    : { left: `${String(before)}px`, right: `${String(after)}px` };
}

/** Has a bar fixed to the window's edge span the page it belongs to alone, and not the main tabs beside that page. */
export const spansItsPage: Attachment<HTMLElement> = (bar) => {
  const page = bar.closest("main");
  if (page === null) {
    return undefined;
  }
  const resizes = new ResizeObserver(() => {
    Object.assign(bar.style, spanOf(page));
  });
  resizes.observe(page);
  return () => {
    resizes.disconnect();
  };
};
