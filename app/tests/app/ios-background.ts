import { pollUntil, type Session } from "./webdriver.ts";

const LEAVE_SCREEN_TIMEOUT_MS = 30_000;
const BACKGROUND_APP_STATES: ReadonlySet<unknown> = new Set([2, 3]);
const PAGE_IS_HIDDEN = "return document.visibilityState === 'hidden';";

async function saysItIsHidden(session: Session): Promise<boolean> {
  try {
    return (await session.run(PAGE_IS_HIDDEN)) === true;
  } catch {
    return false;
  }
}

/** XCTest can go on for good calling an app in front that has left the screen, and the driver's active app rests on the same answer, so the page has the last word; it is not asked sooner, since a page suspended on its way out would hold the driver up for two minutes. */
export async function waitUntilInBackground(
  session: Session,
  bundleId: string,
  timeoutMs = LEAVE_SCREEN_TIMEOUT_MS,
): Promise<void> {
  try {
    await pollUntil(
      async () => {
        const state = await session.runMobileCommand("queryAppState", {
          bundleId,
        });
        return BACKGROUND_APP_STATES.has(state) ? true : undefined;
      },
      timeoutMs,
      "the app in the background",
    );
  } catch (error) {
    if (!(await saysItIsHidden(session))) {
      throw error;
    }
  }
}
