import type { Session } from "./webdriver.ts";

/** An Android phone's page keeps room at its end while a notice is up, and one scrolled into that room moves back as the notice leaves. */
const OUT_OF_THE_NOTICE_ROOM = `const page = document.querySelector("main");
const room = page?.querySelector("[data-notice-room]");
if (page === null || !room) { return true; }
const kept = room.getBoundingClientRect();
const ownEnd = kept.top + Number.parseFloat(getComputedStyle(page).paddingBlockEnd);
return kept.height === 0 || ownEnd >= page.getBoundingClientRect().bottom - 0.5;`;

/** Scrolls the page with a script that answers whether it could, and leaves it where a notice on its way out moves nothing under the next click. */
export async function scrollPage(
  session: Session,
  scroll: string,
  what: string,
): Promise<void> {
  await session.waitUntil(scroll, what);
  await session.waitUntil(
    OUT_OF_THE_NOTICE_ROOM,
    "the page out of the room it keeps for a notice at its end",
  );
}
