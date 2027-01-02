import { tapWithFingerIfShown } from "./ios-finger-tap.ts";
import type { Locator, Session } from "./webdriver.ts";

const SYSTEM_TIMEOUT_MS = 30_000;
const LOOK_TIMEOUT_MS = 2000;

const SHOW_CONTROLS = `document.querySelector("button[aria-label='Show the controls']")`;
const SKIP_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;

export async function skipReaderGuides(session: Session): Promise<void> {
  await session.run(SKIP_GUIDES);
}

/** The reader hides its controls by itself a few seconds after they show, so each look shows them again. */
export async function tapReaderControl(
  session: Session,
  control: string,
  opened: Locator,
  name: string,
): Promise<void> {
  await session.pollOnPage(
    async () => {
      await tapWithFingerIfShown(session, SHOW_CONTROLS);
      await tapWithFingerIfShown(session, control);
      return session.findWithin(opened, LOOK_TIMEOUT_MS);
    },
    SYSTEM_TIMEOUT_MS,
    `${name} open`,
  );
}
