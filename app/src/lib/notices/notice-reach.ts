const CONTROLS =
  "button, a[href], input, select, textarea, [role=radio], [role=switch], [role=slider], [role=option], [role=combobox], [role^=menuitem]";
const PICTURES = "img, canvas, video";

function saysWords(part: Element): boolean {
  return [...part.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== "",
  );
}

/** How far down a scroller's content reaches in what a reader sees of it before `end`, leaving out the empty rest of a page stretched to fill the screen. */
export function contentEnd(scroller: HTMLElement, end: Element): number {
  const area = scroller.getBoundingClientRect();
  let lowest = 0;
  for (const part of scroller.querySelectorAll("*")) {
    if (
      (part.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING) ===
        0 ||
      !(part.matches(`${CONTROLS}, ${PICTURES}`) || saysWords(part))
    ) {
      continue;
    }
    const box = part.getBoundingClientRect();
    const isSeen =
      box.width > 1 &&
      box.height > 1 &&
      box.left < area.right &&
      box.right > area.left &&
      part.closest("[aria-hidden=true]") === null;
    if (isSeen) {
      lowest = Math.max(lowest, box.bottom);
    }
  }
  return lowest - area.top - scroller.clientTop + scroller.scrollTop;
}
