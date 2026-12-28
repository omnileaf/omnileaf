import type { Session } from "./webdriver.ts";

interface PartOfAPage {
  /** A script expression for the element to scroll to, or null while the page has none. */
  readonly element: string;
  readonly block: "center" | "start";
  /** A selector for what is tapped inside it, when that is not the element itself. */
  readonly tapped?: string;
  readonly what: string;
}

/** How far the middle of what is tapped stays above a notice. */
const CLEARANCE_PX = 8;

/** An Android phone's page keeps room at its end while a notice is up and moves back out of that room as the notice leaves, so this scrolls no further than the page goes without it, and answers with the words of a notice it cannot clear by less than what is tapped could move. */
function placing({ element, block, tapped }: PartOfAPage): string {
  return `const part = ${element};
if (part === null) { return false; }
part.scrollIntoView({ block: ${JSON.stringify(block)}, behavior: "instant" });
const page = document.querySelector("main");
const room = page?.querySelector("[data-notice-room]");
if (page === null || !room) { return true; }
const ownEnd = room.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(page).paddingBlockEnd);
page.scrollTop -= Math.max(0, page.getBoundingClientRect().bottom - ownEnd);
const target = ${tapped === undefined ? "part" : `part.querySelector(${JSON.stringify(tapped)}) ?? part`};
const { top, height } = target.getBoundingClientRect();
const middle = top + height / 2;
const notice = [...document.querySelectorAll("[data-sonner-toast]")].find((toast) => {
  const lies = toast.getBoundingClientRect();
  return lies.height > 0 && middle > lies.top - ${String(CLEARANCE_PX)} && middle < lies.bottom + ${String(CLEARANCE_PX)};
});
if (notice === undefined) { return true; }
const covered = middle - (notice.getBoundingClientRect().top - ${String(CLEARANCE_PX)});
if (covered < height / 2) {
  const before = page.scrollTop;
  page.scrollTop += Math.ceil(covered);
  if (page.scrollTop - before >= covered) { return true; }
}
return notice.innerText.trim().replaceAll(/\\s+/g, " ");`;
}

/** Scrolls a page to one of its parts and leaves it where a tap lands on it, whether a notice stays up or leaves meanwhile; it waits for a notice only where no scroll does that. */
export async function scrollPage(
  session: Session,
  part: PartOfAPage,
): Promise<void> {
  await session.waitUntil(`return (${part.element}) !== null;`, part.what);
  const placed = await session.run(placing(part));
  if (placed !== true) {
    await session.waitUntil(
      placing(part),
      typeof placed === "string"
        ? `${part.what} clear of the notice "${placed}"`
        : part.what,
    );
  }
}
