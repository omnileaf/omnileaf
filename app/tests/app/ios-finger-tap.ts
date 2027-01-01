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
