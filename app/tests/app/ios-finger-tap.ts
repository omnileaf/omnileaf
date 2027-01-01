import { isRecord } from "./json.ts";
import { ELEMENT_TIMEOUT_MS, type Session } from "./webdriver.ts";

function tappableCentreOf(element: string): string {
  return `const element = ${element};
if (!element) {
  return null;
}
const { x, y, width, height } = element.getBoundingClientRect();
const centre = { x: x + width / 2, y: y + height / 2 };
return element.contains(document.elementFromPoint(centre.x, centre.y)) ? centre : null;`;
}

/** Moves only the list that holds the element, as a finger would: scrollIntoView also moves a sheet that hides what reaches past it, and takes the sheet's title off the screen. */
function scrolledTo(element: string): string {
  return `const element = ${element};
if (!element) {
  return null;
}
let list = element.parentElement;
while (list && !["auto", "scroll"].includes(getComputedStyle(list).overflowY)) {
  list = list.parentElement;
}
if (list) {
  const { y, height } = element.getBoundingClientRect();
  const shown = list.getBoundingClientRect();
  list.scrollBy({ top: y + height / 2 - shown.y - shown.height / 2, behavior: "instant" });
}
return element.getBoundingClientRect().y;`;
}

/** Says where an element stands and what lies over its middle, for a tap that never found it. */
function placeOf(element: string): string {
  return `const element = ${element};
if (!element) {
  return "no such element";
}
const { x, y, width, height } = element.getBoundingClientRect();
const over = document.elementFromPoint(x + width / 2, y + height / 2);
const named = over === null ? "nothing" : over.cloneNode(false).outerHTML.slice(0, 160);
return width + " by " + height + " at " + x + ", " + y + " in a window of " + innerWidth + " by " + innerHeight + ", with " + named + " at its middle";`;
}

async function tappableCentre(
  session: Session,
  element: string,
): Promise<Record<string, unknown> | undefined> {
  const found = await session.run(tappableCentreOf(element));
  return isRecord(found) ? found : undefined;
}

/** Taps with a finger on the screen, since a menu opens only on a touch pointerup that a WebDriver click never sends, and Appium's XCUITest driver polls for alerts throughout any click in the web view that runs past 2.1 s. */
export async function tapWithFinger(
  session: Session,
  element: string,
  name: string,
): Promise<void> {
  const centre = await session.pollOnPage(
    () => tappableCentre(session, element),
    ELEMENT_TIMEOUT_MS,
    name,
  );
  await session.runMobileCommand("tap", centre);
}

/** Scrolls what stands past the edge of a sheet or a menu into it, and taps it once it has come to rest. */
export async function scrollToAndTapWithFinger(
  session: Session,
  element: string,
  name: string,
): Promise<void> {
  let last: unknown = null;
  try {
    await session.pollOnPage(
      async () => {
        const top = await session.run(scrolledTo(element));
        const isStill = top !== null && top === last;
        last = top;
        return isStill ? true : undefined;
      },
      ELEMENT_TIMEOUT_MS,
      `${name} at rest`,
    );
    await tapWithFinger(session, element, name);
  } catch (error) {
    const place = String(
      await session.run(placeOf(element)).catch(() => "its place is unknown"),
    );
    throw new Error(`${name} could not be tapped: ${place}`, { cause: error });
  }
}

export async function tapWithFingerIfShown(
  session: Session,
  element: string,
): Promise<boolean> {
  const centre = await tappableCentre(session, element);
  if (centre === undefined) {
    return false;
  }
  await session.runMobileCommand("tap", centre);
  return true;
}
