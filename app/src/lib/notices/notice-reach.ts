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

/** The control a sheet's list opens on, or none for a list of words alone; taller rows further down can be read and tapped a part at a time as they scroll by. */
function firstControl(scroller: HTMLElement): Element | undefined {
  return [...scroller.querySelectorAll(CONTROLS)].find(
    (control) => control.getBoundingClientRect().height > 1,
  );
}

/** Whether the control a sheet's list opens on needs more than the top `clear` pixels: either it is taller than that, or the list opens with a part of it further down. */
export function cutsFirstControl(
  scroller: HTMLElement,
  clear: number,
): boolean {
  const control = firstControl(scroller);
  if (control === undefined) {
    return false;
  }
  const { top, height } = control.getBoundingClientRect();
  const start =
    top -
    scroller.getBoundingClientRect().top -
    scroller.clientTop +
    scroller.scrollTop;
  return height > clear || (start < clear && start + height > clear);
}
