import { adbShell } from "./android-settings.ts";
import { clickWhenShown } from "./app-session.ts";
import { type Locator, pollUntil, type Session } from "./webdriver.ts";

const KEYBOARD_TIMEOUT_MS = 60_000;
/** Longer than the keyboard takes to come up, so no tap lands while the dialog moves for it. */
const ARRIVAL_MS = 5_000;

/** The part of the screen the keyboard takes touches on, by its left and top edge. */
const TOUCHED = /touchable region=SkRegion\(\(\d+,(\d+),/u;

/** The phone's own keyboard, as Android tells of it. */
export class ShownKeyboard {
  constructor(private readonly session: () => Session) {}

  async isShown(): Promise<boolean> {
    return (
      (await this.session().runMobileCommand("isKeyboardShown", {})) === true
    );
  }

  /** Gives the keyboard's upper edge in the screen's own pixels, measured by Android and not by the page, which learns of the keyboard later. */
  async top(): Promise<number | undefined> {
    const told = await adbShell("dumpsys", "window", "InputMethod");
    const top = Number(TOUCHED.exec(told)?.[1] ?? 0);
    return top > 0 ? top : undefined;
  }

  /** Android's own slow end of hiding the keyboard can beat the page's request for it after a turn, and a tap on the field asks again. */
  async tapUntilShown(field: Locator): Promise<void> {
    let tappedAt = -Infinity;
    await pollUntil(
      async () => {
        if (await this.isShown()) {
          return true;
        }
        if (performance.now() - tappedAt > ARRIVAL_MS) {
          await clickWhenShown(this.session(), field);
          tappedAt = performance.now();
        }
        return undefined;
      },
      KEYBOARD_TIMEOUT_MS,
      "the keyboard to be shown",
    );
  }

  async waitUntilGone(): Promise<void> {
    await pollUntil(
      async () => ((await this.isShown()) ? undefined : true),
      KEYBOARD_TIMEOUT_MS,
      "the keyboard to be gone",
    );
  }
}
