import type { Session } from "./webdriver.ts";

const KEYBOARD_TIMEOUT_MS = 30_000;
const LEAST_KEYBOARD = 200;

/** Notes the furthest the page is ever moved up from here on, in every frame as well as at the end, since a page put back at once may still have been drawn out of its place. */
export async function watchThePageMove(session: Session): Promise<void> {
  await session.run(`window.furthestUp = 0;
const note = () => { window.furthestUp = Math.max(window.furthestUp, visualViewport.offsetTop, scrollY); };
const noteEachFrame = () => { note(); requestAnimationFrame(noteEachFrame); };
visualViewport.addEventListener("scroll", note);
noteEachFrame();`);
}

export async function furthestThePageMoved(session: Session): Promise<number> {
  return Number(await session.run("return window.furthestUp;"));
}

export async function waitForTheKeyboard(session: Session): Promise<void> {
  await session.waitUntil(
    `return visualViewport.height < screen.height - ${String(LEAST_KEYBOARD)};`,
    "the keyboard open",
    KEYBOARD_TIMEOUT_MS,
  );
}

export async function putTheKeyboardAway(session: Session): Promise<void> {
  await session.run("document.activeElement.blur();");
  await session.waitUntil(
    "return visualViewport.height === screen.height;",
    "the keyboard away",
    KEYBOARD_TIMEOUT_MS,
  );
}
