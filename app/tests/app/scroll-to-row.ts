import { adbShell } from "./android-settings.ts";
import {
  type ElementSize,
  type Locator,
  pollUntil,
  type Session,
} from "./webdriver.ts";

const ROW_TIMEOUT_MS = 30_000;
const ROW_SETTLES_MS = 2_000;
const SCREEN_SIZE = /(\d+)x(\d+)$/;
const SLOW_ENOUGH_NOT_TO_FLING_MS = 1_000;

/** The most of the screen's height the navigation bar takes on the test screens, where a tap meant for a row under it lands on the bar. */
const NAVIGATION_BAR = 0.075;

async function screenSize(): Promise<ElementSize> {
  const size = SCREEN_SIZE.exec(await adbShell("wm", "size"));
  return { width: Number(size?.[1]), height: Number(size?.[2]) };
}

export async function topOfTheNavigationBar(): Promise<number> {
  return (await screenSize()).height * (1 - NAVIGATION_BAR);
}

async function scrollDownALittle(): Promise<void> {
  const { width, height } = await screenSize();
  const middle = width / 2;
  await adbShell(
    "input",
    "swipe",
    ...[middle, height * 0.6, middle, height * 0.3].map((place) =>
      String(Math.round(place)),
    ),
    String(SLOW_ENOUGH_NOT_TO_FLING_MS),
  );
}

/** Taps a row of a system list once its middle is above the bar covering the list's end, scrolling a little at a time, since Android keeps a row below the fold out of what a driver sees and the driver's own scroll takes the page folding its title for the end of the list. */
export async function scrollToAndTap(
  session: Session,
  row: Locator,
  topOfTheBar: () => Promise<number> = topOfTheNavigationBar,
): Promise<void> {
  /** Where the row was last, since the list's last row stops moving under a bar whose height differs between devices and is then tapped where it is. */
  let lastAt: number | undefined;
  const shown = await pollUntil(
    async () => {
      const found = await session.findWithin(row, ROW_SETTLES_MS);
      if (found !== undefined) {
        const [{ y, height }, bar] = await Promise.all([
          found.rect(),
          topOfTheBar(),
        ]);
        const at = y + height / 2;
        if (at < bar || at === lastAt) {
          return found;
        }
        lastAt = at;
      }
      await scrollDownALittle();
      return undefined;
    },
    ROW_TIMEOUT_MS,
    `the row at ${row.value}`,
  );
  await shown.click();
}
