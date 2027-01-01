import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
} from "vitest";

import { adbShell, androidSetting } from "./android-settings.ts";
import {
  clickWhenShown,
  describeOnEmulator,
  openLibraryPage,
} from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { ShownKeyboard } from "./shown-keyboard.ts";
import { turnByHand, turnedTo, type Way } from "./turned-phone.ts";
import { pollUntil, WebDriverError, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 240_000;
const ANSWER_TIMEOUT_MS = 60_000;
const WAYS = ["sideways", "upright", "sideways"] as const;
const TYPED = "2";
const TYPED_ON = "99";
const WRONG = `${TYPED}${TYPED_ON}`;
const BACK_KEY = "4";
const BARS_ARRIVE_MS = 2000;
const COVERED = "element click intercepted";
const FADED = "element not interactable";
const TUCKED_AWAY: readonly string[] = [COVERED, FADED];
const WIDEST_SHEET = 640;
const TEXT_SIZES = [
  { text: "the usual text", scale: "1.0" },
  { text: "larger text", scale: "1.3" },
  { text: "Android's largest text", scale: "2.0" },
] as const;

const fontScale = androidSetting("system", "font_scale");

const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const MORE = xpath("//button[starts-with(@aria-label, 'More for ')]");
const SHOW_CONTROLS = xpath("//button[@aria-label='Show the controls']");
const action = (name: string) =>
  xpath(
    `//*[normalize-space()='${name}'][self::button or @role='menuitem' or @role='button']`,
  );
const inDialog = (name: string) =>
  xpath(`//*[@role='dialog']//button[normalize-space()='${name}']`);
const FIELD = xpath("//*[@role='dialog']//input");
const CORNER = xpath("//button[@aria-label='Top left corner']");
const CROP_BACK = xpath("//*[@role='dialog']//button[@aria-label='Back']");

const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;
const NO_DIALOG = "return document.querySelector('[role=dialog]') === null;";
const WHOLE = `const isWhole = (element) => {
  const { left, top, right, bottom, width } = element.getBoundingClientRect();
  return width > 0 && left >= 0 && top >= 0 && right < innerWidth + 1 && bottom < innerHeight + 1;
};
const dialog = document.querySelector("[role=dialog]");
const named = (name) => [...dialog.querySelectorAll("button")].find((button) => button.textContent.trim() === name);`;
const overKeyboard = (typed: string, top: number) => `${WHOLE}
const field = dialog.querySelector("input");
const wrong = dialog.querySelector("[role=alert]");
const isWrong = field.getAttribute("aria-invalid") === "true";
return field.value === "${typed}" && isWrong === ${String(typed === WRONG)} && [field, named("Cancel"), named("Jump"), ...(isWrong ? [wrong] : [])].every((element) => isWhole(element) && element.getBoundingClientRect().bottom * devicePixelRatio <= ${String(top)} + 1);`;
const IS_A_SHEET = `const { width, bottom } = document.querySelector("[role=dialog]").getBoundingClientRect();
return width <= Math.min(innerWidth, ${String(WIDEST_SHEET)}) + 1 && Math.abs(bottom - innerHeight) < 1;`;
const CHOSEN = `return document.querySelector("[data-panel-crop-selection]").getAttribute("style");`;
const REVIEW_IN_REACH = `${WHOLE}
const picture = dialog.querySelector("img[alt='Selected panel']");
return picture !== null && picture.naturalWidth > 0 && [picture, named("Save image"), named("Share image")].every(isWhole);`;
const CROP_IN_REACH = `${WHOLE}
const box = dialog.getBoundingClientRect();
return Math.abs(box.width - innerWidth) < 1 && Math.abs(box.height - innerHeight) < 1 && [...dialog.querySelectorAll("button")].every(isWhole);`;

describeOnEmulator(
  "the reader's dialogs on a phone that turns",
  (appSession) => {
    const keyboard = new ShownKeyboard(appSession);
    let turnTo: (way: Way) => Promise<void>;

    useSampleLibraryFromFiles(appSession);

    beforeAll(async () => {
      await appSession().run(SKIP_READER_GUIDES);
    });

    beforeEach(async () => {
      const scaleBefore = await fontScale.read();
      onTestFinished(() => fontScale.restore(scaleBefore));
      const turn = await turnByHand();
      turnTo = async (way) => {
        await turn(way);
        await appSession().waitUntil(
          turnedTo(way),
          `the page drawn ${way}`,
          ANSWER_TIMEOUT_MS,
        );
      };
    });

    afterEach(async () => {
      await appSession().pollOnPage(
        async () => {
          if ((await appSession().run(IN_THE_READER)) !== true) {
            return true;
          }
          await adbShell("input", "keyevent", BACK_KEY);
          return undefined;
        },
        ANSWER_TIMEOUT_MS,
        "out of the reader",
      );
    });

    async function readOnItsSide(scale: string): Promise<void> {
      const session = appSession();
      await fontScale.put(scale);
      await openLibraryPage(session);
      await clickWhenShown(session, FIRST_SERIES_COVER);
      await clickWhenShown(session, FIRST_BOOK);
      await session.waitUntil(IN_THE_READER, "the reader");
      await session.waitUntil(PAGE_DRAWN, "the first page drawn");
      await turnTo("sideways");
    }

    /** The reader tucks its controls away by itself, so they are shown again when they go before the click reaches them. */
    async function openMore(): Promise<true | undefined> {
      const reveal = await appSession().findWithin(SHOW_CONTROLS, 0);
      await reveal?.clickUnlessStale();
      const more = await appSession().findWithin(MORE, BARS_ARRIVE_MS);
      if (more === undefined) {
        return undefined;
      }
      try {
        await more.click(0);
        return true;
      } catch (error) {
        if (
          error instanceof WebDriverError &&
          TUCKED_AWAY.includes(error.code)
        ) {
          return undefined;
        }
        throw error;
      }
    }

    async function chooseFromMore(name: string): Promise<void> {
      await pollUntil(openMore, ANSWER_TIMEOUT_MS, "the reader's More menu");
      await clickWhenShown(appSession(), action(name));
    }

    async function waitUntilOverKeyboard(
      number: string,
      when: string,
    ): Promise<void> {
      await appSession().pollOnPage(
        async () => {
          const top = await keyboard.top();
          return top !== undefined &&
            (await appSession().run(overKeyboard(number, top))) === true
            ? true
            : undefined;
        },
        ANSWER_TIMEOUT_MS,
        `the number and both buttons over the keyboard ${when}`,
      );
    }

    for (const { text, scale } of TEXT_SIZES) {
      test(
        `Jump to page keeps its number and both buttons over the keyboard with ${text}`,
        { timeout: TEST_TIMEOUT_MS },
        async () => {
          const session = appSession();
          await readOnItsSide(scale);
          await chooseFromMore("Jump to page");
          await keyboard.tapUntilShown(FIELD);
          await session.waitUntil(IS_A_SHEET, "a sheet from the bottom");
          await adbShell("input", "text", TYPED);

          for (const way of WAYS) {
            await turnTo(way);
            await keyboard.tapUntilShown(FIELD);
            await waitUntilOverKeyboard(TYPED, way);
          }
          await adbShell("input", "text", TYPED_ON);
          await clickWhenShown(session, inDialog("Jump"));
          await waitUntilOverKeyboard(WRONG, "with what is wrong");
          await adbShell("input", "text", TYPED);
          await waitUntilOverKeyboard(TYPED, "once put right");
          await clickWhenShown(session, inDialog("Jump"));

          await session.waitUntil(NO_DIALOG, "the page jumped to");
          expect(await session.run(IN_THE_READER)).toBe(true);
        },
      );

      test(
        `Save a panel fills the screen and keeps its crop with ${text}`,
        { timeout: TEST_TIMEOUT_MS },
        async () => {
          const session = appSession();
          await readOnItsSide(scale);
          await chooseFromMore("Save a panel");
          await session.waitFor(CORNER);
          const chosen = await session.run(CHOSEN);

          for (const way of WAYS) {
            await turnTo(way);
            await session.waitUntil(
              CROP_IN_REACH,
              `the whole of Save a panel ${way}`,
              ANSWER_TIMEOUT_MS,
            );
            expect(await session.run(CHOSEN)).toBe(chosen);
          }
          await clickWhenShown(session, inDialog("Review crop"));
          for (const way of WAYS) {
            await turnTo(way);
            await session.waitUntil(
              REVIEW_IN_REACH,
              `the panel and both buttons in reach ${way}`,
              ANSWER_TIMEOUT_MS,
            );
          }

          await clickWhenShown(session, CROP_BACK);
          await session.waitFor(CORNER);
          await clickWhenShown(session, CROP_BACK);
          await session.waitUntil(NO_DIALOG, "Save a panel closed");
        },
      );
    }
  },
);
