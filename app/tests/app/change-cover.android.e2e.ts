import { beforeAll, expect, test } from "vitest";

import { adbShell } from "./android-settings.ts";
import {
  isAppLocked,
  setScreenLock,
  turnAppLockOff,
  turnAppLockOn,
} from "./app-lock.ts";
import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { isRecord } from "./json.ts";
import { pushNoisyPage } from "./made-pages.ts";
import { dragOnThePage, type Place, spreadTwoFingers } from "./page-touches.ts";
import { FIRST_SERIES_COVER } from "./sample-book.ts";
import { onATabletScreen } from "./tablet-screen.ts";
import { type Locator, type Session, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const SYSTEM_TIMEOUT_MS = 30_000;
const BACK_KEY = 4;

const PICTURES = "/sdcard/Pictures/omnileaf-e2e-cover";
const PICTURE_SIZE = { width: 1000, height: 800 };
/** The first picture of Android's photo picker, which lists the newest first. */
const NEWEST_PICTURE = xpath(
  "(//*[contains(@resource-id, ':id/icon_thumbnail')])[1]",
);

const MORE = xpath("//button[starts-with(@aria-label, 'More')]");
const SHOW_CONTROLS = xpath("//button[@aria-label='Show the controls']");
const FIRST_BOOK = xpath("(//main//a[starts-with(@href, '/read/')])[1]");
const menuItem = (name: string): Locator =>
  xpath(
    `//*[normalize-space()='${name}'][self::button or @role='menuitem' or @role='button']`,
  );
const inDialog = (button: string): Locator =>
  xpath(`//*[@role='dialog']//button[${button}]`);
const CHANGE_COVER = menuItem("Change cover…");
const USE_AS_COVER = menuItem("Use as cover");
const CHOOSE_A_PAGE = inDialog("normalize-space()='Choose a page'");
const CHOOSE_A_PICTURE = inDialog("normalize-space()='Choose a picture'");
const USE_ORIGINAL = inDialog("normalize-space()='Use original cover'");
const FIRST_LISTED_BOOK = inDialog("starts-with(normalize-space(), 'Volume')");
const SECOND_PAGE = inDialog("@aria-label='Page 2'");
const SET_COVER = inDialog("normalize-space()='Set cover'");
const UNDO = xpath(
  "//*[@data-sonner-toast][contains(., 'Cover changed')]//button[normalize-space()='Undo']",
);

const SKIP_READER_GUIDES = `for (const key of ["leftToRight", "rightToLeft", "strip", "zones.edges", "zones.lShape", "zones.kindle", "zones.sides"]) {
  localStorage.setItem("omnileaf.readerGuide." + key, "seen");
}
return true;`;
const IN_THE_READER = "return location.pathname.startsWith('/read/');";
const PAGE_DRAWN = `return [...document.querySelectorAll("main img[alt='Page 1']")].some((page) => page.complete && page.naturalWidth > 0);`;
const SHOWN_COVER = `const cover = document.querySelector("main [role=img][aria-label^='Cover of'] img");
return cover !== null && cover.complete && cover.naturalWidth > 0
  ? { address: cover.currentSrc, shape: cover.naturalWidth / cover.naturalHeight }
  : null;`;
const IS_PLACED = `return [...document.querySelectorAll("[role=dialog] button")].some((button) => button.textContent.trim() === "Set cover" && !button.disabled);`;
const PLACED = `const box = (element) => element.getBoundingClientRect();
const frame = document.querySelector("[data-cover-frame]");
const at = box(frame);
const picture = box(frame.querySelector("img"));
return {
  x: (picture.x - at.x) / at.width,
  width: picture.width / at.width,
  across: (at.x + at.width / 2) / innerWidth,
  down: (at.y + at.height / 2) / innerHeight,
};`;
const titled = (title: string): string =>
  `return [...document.querySelectorAll("[role=dialog] h2")].some((heading) => heading.checkVisibility() && heading.textContent.trim().startsWith(${JSON.stringify(title)}));`;
const BOOKS_BESIDE_PAGES = `const boxOf = (name) => document.querySelector("[role=dialog] ul[aria-label=" + name + "]")?.getBoundingClientRect();
const [books, pages] = [boxOf("Books"), boxOf("Pages")];
return books !== undefined && pages !== undefined && pages.left >= books.right;`;
const NO_DIALOG = "return document.querySelector('[role=dialog]') === null;";

interface ShownCover {
  readonly address: string;
  readonly shape: number;
}

interface Placed {
  /** Where the picture starts and how wide it is, in widths of the frame. */
  readonly x: number;
  readonly width: number;
  readonly middle: Place;
}

function numbersOf(answer: unknown, names: readonly string[]): number[] {
  return names.map((name) => {
    const value = isRecord(answer) ? answer[name] : undefined;
    if (typeof value !== "number") {
      throw new Error(`the page gave no ${name}`);
    }
    return value;
  });
}

async function pressBack(session: Session): Promise<void> {
  await session.runMobileCommand("pressKey", { keycode: BACK_KEY });
}

/** Leaves every screen of the cover, which would stand over the next test. */
async function leaveTheCover(session: Session): Promise<void> {
  while ((await session.run(NO_DIALOG)) !== true) {
    await pressBack(session);
  }
}

describeOnEmulator(
  "changing a series' cover",
  (appSession) => {
    useSampleLibraryFromFiles(appSession);

    beforeAll(async () => {
      await appSession().run(SKIP_READER_GUIDES);
    });

    async function press(button: Locator): Promise<void> {
      await (await appSession().waitFor(button, SYSTEM_TIMEOUT_MS)).click();
    }

    async function isShown(title: string): Promise<void> {
      await appSession().waitUntil(titled(title), title);
    }

    /** The cover on the series page once it is drawn, and is another than the one given. */
    async function coverAfter(
      before: ShownCover | undefined,
    ): Promise<ShownCover> {
      return appSession().pollOnPage(
        async () => {
          const cover = await appSession().run(SHOWN_COVER);
          if (!isRecord(cover) || typeof cover.address !== "string") {
            return undefined;
          }
          const [shape = 0] = numbersOf(cover, ["shape"]);
          return cover.address === before?.address
            ? undefined
            : { address: cover.address, shape };
        },
        SYSTEM_TIMEOUT_MS,
        before === undefined ? "the series' cover" : "another cover",
      );
    }

    async function openTheSeries(): Promise<ShownCover> {
      await press(FIRST_SERIES_COVER);
      return coverAfter(undefined);
    }

    async function openTheSheet(): Promise<void> {
      await press(MORE);
      await press(CHANGE_COVER);
      await isShown("Change cover");
    }

    async function placed(): Promise<Placed> {
      await appSession().waitUntil(IS_PLACED, "the picture in its frame");
      const [x = 0, width = 0, across = 0, down = 0] = numbersOf(
        await appSession().run(PLACED),
        ["x", "width", "across", "down"],
      );
      return { x, width, middle: { across, down } };
    }

    /** The photo picker shows what Android's index of pictures holds. */
    async function pushAPicture(): Promise<void> {
      await pushNoisyPage(PICTURES, PICTURE_SIZE);
      await adbShell(
        "am",
        "broadcast",
        "-a",
        "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
        "-d",
        `file://${PICTURES}/001.png`,
      );
    }

    async function chooseThePicture(): Promise<void> {
      await press(CHOOSE_A_PICTURE);
      await appSession().inNativeContext(() => press(NEWEST_PICTURE));
      await isShown("Place the cover");
    }

    async function goBackToTheOriginal(
      changed: ShownCover,
    ): Promise<ShownCover> {
      await openTheSheet();
      await press(USE_ORIGINAL);
      return coverAfter(changed);
    }

    test(
      "sets a page placed with two fingers and one, and undoes it",
      async () => {
        const original = await openTheSeries();
        await openTheSheet();
        await press(CHOOSE_A_PAGE);
        await press(FIRST_LISTED_BOOK);
        await press(SECOND_PAGE);
        const first = await placed();

        await spreadTwoFingers(appSession(), first.middle);
        const zoomed = await placed();
        await dragOnThePage(appSession(), first.middle, {
          across: first.middle.across - 0.1,
          down: first.middle.down,
        });
        const moved = await placed();
        await press(SET_COVER);
        const changed = await coverAfter(original);
        await press(UNDO);

        expect(zoomed.width).toBeGreaterThan(first.width * 1.5);
        expect(moved.width).toBeCloseTo(zoomed.width, 2);
        expect(moved.x).toBeLessThan(zoomed.x - 0.05);
        expect(changed.shape).toBeCloseTo(2 / 3, 1);
        expect(await coverAfter(changed)).toEqual(original);
      },
      TEST_TIMEOUT_MS,
    );

    test(
      "sets the page being read, and goes back to the original cover",
      async () => {
        const original = await openTheSeries();
        await press(FIRST_BOOK);
        await appSession().waitUntil(IN_THE_READER, "the reader");
        await appSession().waitUntil(PAGE_DRAWN, "the first page drawn");
        const reveal = await appSession().findWithin(SHOW_CONTROLS, 0);
        await reveal?.click();
        await press(MORE);
        await press(USE_AS_COVER);
        await spreadTwoFingers(appSession(), (await placed()).middle);
        await press(SET_COVER);
        await appSession().waitUntil(NO_DIALOG, "the reader again");
        expect(await appSession().run(IN_THE_READER)).toBe(true);

        await pressBack(appSession());
        const changed = await coverAfter(original);

        expect(changed.shape).toBeCloseTo(2 / 3, 1);
        expect(await goBackToTheOriginal(changed)).toEqual(original);
      },
      TEST_TIMEOUT_MS,
    );

    test(
      "sets a picture chosen with Android's photo picker",
      async () => {
        try {
          await pushAPicture();
          const original = await openTheSeries();
          await openTheSheet();
          await chooseThePicture();
          const first = await placed();
          await press(SET_COVER);
          const changed = await coverAfter(original);

          expect(first.width).toBeCloseTo(
            (PICTURE_SIZE.width / PICTURE_SIZE.height) * (3 / 2),
            2,
          );
          expect(changed.shape).toBeCloseTo(2 / 3, 1);
          expect(await goBackToTheOriginal(changed)).toEqual(original);
        } finally {
          await adbShell(`rm -rf '${PICTURES}'`);
        }
      },
      TEST_TIMEOUT_MS,
    );

    test(
      "goes on from Android's photo picker with the app lock set to straight away",
      async () => {
        const removeScreenLock = await setScreenLock();
        try {
          await pushAPicture();
          await turnAppLockOn(appSession(), "immediately");
          await openTheSeries();
          await openTheSheet();

          await chooseThePicture();

          expect(await isAppLocked(appSession())).toBe(false);
          expect((await placed()).width).toBeGreaterThan(1);
        } finally {
          await turnAppLockOff(appSession()).finally(removeScreenLock);
          await adbShell(`rm -rf '${PICTURES}'`);
        }
      },
      TEST_TIMEOUT_MS,
    );

    test(
      "goes back one screen at a time with Android's Back",
      async () => {
        const original = await openTheSeries();
        await openTheSheet();
        await press(CHOOSE_A_PAGE);
        await press(FIRST_LISTED_BOOK);
        await press(SECOND_PAGE);
        await isShown("Place the cover");

        await pressBack(appSession());
        await isShown("Choose a page");
        await pressBack(appSession());
        await isShown("Choose a book");
        await pressBack(appSession());
        await isShown("Change cover");
        await pressBack(appSession());
        await appSession().waitUntil(NO_DIALOG, "the series again");

        expect(await coverAfter(undefined)).toEqual(original);
      },
      TEST_TIMEOUT_MS,
    );

    test(
      "sets a page chosen beside the books on a tablet's screen",
      async () => {
        const original = await openTheSeries();

        const { first, zoomed } = await onATabletScreen(
          appSession(),
          async () => {
            await openTheSheet();
            await press(CHOOSE_A_PAGE);
            await appSession().waitUntil(
              BOOKS_BESIDE_PAGES,
              "the books beside the pages",
            );
            await press(SECOND_PAGE);
            const first = await placed();
            await spreadTwoFingers(appSession(), first.middle);
            const zoomed = await placed();
            await press(SET_COVER);
            return { first, zoomed };
          },
        );
        const changed = await coverAfter(original);

        expect(zoomed.width).toBeGreaterThan(first.width * 1.5);
        expect(changed.shape).toBeCloseTo(2 / 3, 1);
        expect(await goBackToTheOriginal(changed)).toEqual(original);
      },
      TEST_TIMEOUT_MS,
    );
  },
  leaveTheCover,
);
