import {
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  test,
} from "vitest";

import { adbShell } from "./android-settings.ts";
import {
  clickRowOfPage,
  clickWhenShown,
  describeOnEmulator,
  mainNavigationLink,
  openLibraryPage,
  openSettingsPage,
  SHOWN_PATH,
} from "./app-session.ts";
import { clearTestApp } from "./cleared-app.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { turnByHand } from "./turned-phone.ts";
import { type Locator, pollUntil, xpath } from "./webdriver.ts";

const TEST_TIMEOUT_MS = 180_000;
const ANSWER_TIMEOUT_MS = 60_000;
/** Longer than the keyboard takes to come up, so no tap lands while the dialog moves for it. */
const KEYBOARD_ARRIVAL_MS = 5_000;
const PASSWORD = "samplepassword";
const BACKUPS = "/settings/backups";
const BACK_UP = `return window.__TAURI_INTERNALS__.invoke("back_up_now").then(({ kind }) => kind);`;
const orientScreen = (
  orientation: "followDevice" | "portraitOnPhones",
): string =>
  `return window.__TAURI_INTERNALS__.invoke("orient_screen", { orientation: "${orientation}" }).then(() => true);`;
const BACK_KEY = "4";
/** A wide window lists the sections beside the page, a narrow one on a page of their own. */
const BACKUPS_SECTION = xpath(`//main//a[@href='${BACKUPS}']`);
const SAVE_A_COPY = xpath("//main//button[normalize-space()='Save a copy…']");
const COPY_PASSWORD = xpath(
  "//*[@role='dialog']//input[@id=//label[starts-with(normalize-space(), 'Password')]/@for]",
);
const COPY_CANCEL = xpath(
  "//*[@role='dialog']//button[normalize-space()='Cancel']",
);
const NEWEST_BACKUP = xpath("(//main//li[@data-backup-at])[1]//button");
const RESTORE = xpath(
  "//*[@role='alertdialog']//button[normalize-space()='Restore']",
);
const UNDO = xpath(
  "//*[@data-sonner-toast][.//*[normalize-space()='Library restored']]//button[normalize-space()='Undo']",
);
const TYPED_IN_VIEW = `
  const field = document.activeElement;
  const { top, bottom } = field.getBoundingClientRect();
  return field.value === ${JSON.stringify(PASSWORD)} && top >= 0 && bottom <= innerHeight;`;
const NOTHING_CUT_OFF = `
  const dialog = document.querySelector("[role=dialog], [role=alertdialog]");
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return left >= 0 && top >= 0 && right < innerWidth + 1 && bottom < innerHeight + 1;`;

const WAYS = ["sideways", "upright", "sideways"] as const;

/** The app holds a phone upright outside the reader, so the tests let it turn as the reader does. */
describeOnEmulator("Backups in a phone's window that turns", (appSession) => {
  let turnTo: (way: (typeof WAYS)[number]) => Promise<void>;

  useSampleLibraryFromFiles(appSession);

  beforeAll(async () => {
    expect(await appSession().run(BACK_UP)).toBe("written");
  }, TEST_TIMEOUT_MS);

  async function isKeyboardShown(): Promise<boolean> {
    return (
      (await appSession().runMobileCommand("isKeyboardShown", {})) === true
    );
  }

  /** Android's own slow end of hiding the keyboard can beat the page's request for it after a turn, and a tap on the field asks again. */
  async function tapUntilKeyboardShown(field: Locator): Promise<void> {
    let tappedAt = -Infinity;
    await pollUntil(
      async () => {
        if (await isKeyboardShown()) {
          return true;
        }
        if (performance.now() - tappedAt > KEYBOARD_ARRIVAL_MS) {
          await clickWhenShown(appSession(), field);
          tappedAt = performance.now();
        }
        return undefined;
      },
      ANSWER_TIMEOUT_MS,
      "the keyboard to be shown",
    );
  }

  async function waitUntilKeyboardIsGone(): Promise<void> {
    await pollUntil(
      async () => ((await isKeyboardShown()) ? undefined : true),
      ANSWER_TIMEOUT_MS,
      "the keyboard to be gone",
    );
  }

  beforeEach(async () => {
    const turn = await turnByHand();
    onTestFinished(async () => {
      await appSession().run(orientScreen("portraitOnPhones"));
    });
    await appSession().run(orientScreen("followDevice"));
    turnTo = async (way) => {
      await turn(way);
      await appSession().waitUntil(
        `return (innerWidth > Math.min(screen.width, screen.height)) === ${String(way === "sideways")};`,
        `the page drawn ${way}`,
        ANSWER_TIMEOUT_MS,
      );
    };
    await openLibraryPage(appSession());
  });

  afterAll(clearTestApp);

  test(
    "keeps a password being typed, in view over the keyboard",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await openSettingsPage(session, "Backups");
      await clickRowOfPage(session, SAVE_A_COPY);
      await tapUntilKeyboardShown(COPY_PASSWORD);
      await adbShell("input", "text", PASSWORD);

      for (const way of WAYS) {
        await turnTo(way);
        await session.waitUntil(
          TYPED_IN_VIEW,
          `the password typed, in view ${way}`,
          ANSWER_TIMEOUT_MS,
        );
        await session.waitUntil(NOTHING_CUT_OFF, `the whole sheet ${way}`);
      }
      await tapUntilKeyboardShown(COPY_PASSWORD);
      await adbShell("input", "keyevent", BACK_KEY);
      await waitUntilKeyboardIsGone();
      expect(await session.run(SHOWN_PATH)).toBe(BACKUPS);
      await clickWhenShown(session, COPY_CANCEL);
    },
  );

  test(
    "opens on its side, and restores a backup once turned",
    { timeout: TEST_TIMEOUT_MS },
    async () => {
      const session = appSession();
      await turnTo("sideways");
      await clickWhenShown(session, mainNavigationLink("Settings"));
      await clickRowOfPage(session, BACKUPS_SECTION);
      await clickRowOfPage(session, NEWEST_BACKUP);
      await session.waitFor(RESTORE);

      for (const way of ["upright", "sideways"] as const) {
        await turnTo(way);
        await session.waitFor(RESTORE);
        await session.waitUntil(NOTHING_CUT_OFF, `the whole dialog ${way}`);
      }
      await clickWhenShown(session, RESTORE);

      await session.waitFor(UNDO, ANSWER_TIMEOUT_MS);
      expect(await session.run(SHOWN_PATH)).toBe(BACKUPS);
    },
  );
});
