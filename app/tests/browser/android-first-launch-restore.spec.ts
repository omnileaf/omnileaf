import type { Locator, Page } from "@playwright/test";

import type { ChosenBackup, FolderToLink } from "../../src/lib/ipc/bindings.ts";
import { FakeBackupWork } from "../../src/lib/ipc/fake-backup-work.ts";
import {
  CommandFailure,
  emitFakeEvent,
  type FakeBackend,
} from "./fake-backend.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  rescanning,
  settle,
  test,
} from "./fixtures.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { turnOnScreenshotMode } from "./screenshot-mode-names.ts";

const SAMPLE_NOW = new Date("2026-12-20T16:45:00Z");
const HOME_TITLE = "Where Omnileaf saves your data";
const LINK_TITLE = "Already have comics or books?";
const COUNTED_STEPS = "1 of 3";
const NEWEST_FILE = "omnileaf-2026-10-12-0900.omnileaf-backup";
const SAMPLE_PASSWORD = "sample password";

function notice(page: Page, title: string): Locator {
  return page.getByRole("listitem").filter({ hasText: title });
}

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

function sampleWith(
  asked: Readonly<Record<string, string>> = {},
  adapt: (backend: FakeBackend) => FakeBackend = (backend) => backend,
): void {
  const sample = freshSampleLibraryOn("android", { launch: "first", ...asked });
  test.use({
    backend: adapt(sample.backend),
    timezoneId: "UTC",
    locale: "en-GB",
  });
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Android phones restore a backup first");
    sample.startAfresh();
    await serveSampleArt(page);
    await page.clock.setFixedTime(SAMPLE_NOW);
  });
}

/** Holds each read of a backup until the test lets the oldest one finish. */
class HeldRead {
  readonly waiting: (() => void)[] = [];

  held(): Promise<void> {
    return new Promise((settle) => {
      this.waiting.push(settle);
    });
  }

  async finish(): Promise<void> {
    await expect.poll(() => this.waiting.length).toBeGreaterThan(0);
    this.waiting.shift()?.();
  }

  forget(): void {
    this.waiting.length = 0;
  }
}

async function welcomeBack(page: Page): Promise<void> {
  await page.goto("/first-launch");
  await button(page, "I’ve used Omnileaf before").tap();
  await expect(heading(page, "Welcome back")).toBeFocused();
}

async function yourBackup(page: Page): Promise<void> {
  await welcomeBack(page);
  await page.getByRole("button", { name: /^Restore a backup file/ }).tap();
  await expect(heading(page, "Your backup")).toBeFocused();
}

async function restored(page: Page): Promise<void> {
  await yourBackup(page);
  await button(page, "Restore").tap();
  await expect(heading(page, HOME_TITLE)).toBeFocused();
}

const NONE_READABLE = "Couldn’t read the backups in this folder.";
const DAMAGED = "This backup is damaged and can’t be read.";
const READABLE_DAY = "2026-10-11";

async function noneReadable(page: Page, words: string): Promise<void> {
  await page.goto("/first-launch");
  await button(page, "Get started").tap();
  await button(page, "Restore the newest").tap();
  await expect(notice(page, words)).toBeVisible();
  await expect(heading(page, HOME_TITLE)).toBeFocused();
}

test.describe(
  "bringing a library back at first launch on an Android phone",
  { tag: "@native" },
  () => {
    test.describe("from a backup file", () => {
      const choices: unknown[] = [];

      sampleWith({}, (backend) => ({
        ...backend,
        setLibraryAdultContent: (chosen) => {
          choices.push(chosen);
          return null;
        },
      }));

      test.beforeEach(() => {
        choices.length = 0;
      });

      test("greys Sync's icon at 38% and its words, each in its own colour, at 30%", async ({
        page,
      }) => {
        await welcomeBack(page);
        const sync = page.getByRole("button", { name: /^Sync/ });
        const restore = page.getByRole("button", {
          name: /^Restore a backup file/,
        });
        await expect(sync).toBeDisabled();

        const looks = (row: Locator) =>
          row.evaluate((element) => {
            const icon = element.querySelector("[data-icon]");
            const line = element.querySelector("[data-row-line]");
            const title = line?.previousElementSibling;
            const words = line?.parentElement;
            const styleOf = (part: Element | null | undefined) =>
              part == null ? undefined : getComputedStyle(part);
            return {
              fades: [styleOf(icon)?.opacity, styleOf(words)?.opacity],
              colours: [icon, title, line].map((part) => styleOf(part)?.color),
            };
          });
        const [off, on] = [await looks(sync), await looks(restore)];

        expect(on.fades).toEqual(["1", "1"]);
        expect(off.fades).toEqual(["0.38", "0.3"]);
        expect(off.colours).toEqual(on.colours);
        expect(new Set(on.colours).size).toBe(2);
      });

      test("shows what the backup is, restores it, links its folders and opens the library without asking for choices", async ({
        page,
      }) => {
        await yourBackup(page);

        const facts = page.locator("main dl > div");
        await expect(facts).toHaveText([
          /^\s*Made\s+20 December 2026, 14:02 · Pixel 9 Pro\s*$/u,
          /^\s*Holds\s+Progress for 1,204 books · 86 bookmarks · 12 categories · 14 tags\s*$/u,
        ]);
        await expect(page.getByText("This replaces")).toHaveCount(0);
        await expect(page.getByText("You’ve read since then")).toHaveCount(0);
        await button(page, "Restore").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(button(page, "Undo")).toHaveCount(0);
        await expect(page.getByText(COUNTED_STEPS)).toHaveCount(0);

        await button(page, "Continue").tap();
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        const fromBackup = page.getByRole("region", {
          name: "From your backup",
        });
        await expect(fromBackup.getByRole("listitem")).toHaveText([
          /Comics\s+was Internal storage › Comics\s+Link/u,
          /Manga\s+was SD card › Manga\s+Link/u,
        ]);
        await expect(page.getByRole("progressbar")).toHaveCount(0);

        await button(page, "Continue").tap();
        await button(page, "Open my library").tap();
        await expect(page).toHaveURL("/");
        expect(choices).toEqual([]);
      });

      test("links a folder of the backup, which then leaves the list", async ({
        page,
      }) => {
        await restored(page);
        await button(page, "Continue").tap();
        const fromBackup = page.getByRole("region", {
          name: "From your backup",
        });

        await fromBackup.getByRole("button", { name: "Link Comics" }).tap();
        await page
          .getByRole("alertdialog", { name: "Pick a folder" })
          .getByRole("button", { name: "Continue" })
          .tap();

        await expect(fromBackup.getByRole("listitem")).toHaveText([/Manga/]);
      });

      test("Back goes from each step to the one before, and the backup is chosen again after it", async ({
        page,
      }) => {
        await yourBackup(page);

        await button(page, "Back").tap();
        await expect(heading(page, "Welcome back")).toBeFocused();
        await page
          .getByRole("button", { name: /^Restore a backup file/ })
          .tap();
        await expect(heading(page, "Your backup")).toBeFocused();
        await page.goBack();
        await expect(heading(page, "Welcome back")).toBeFocused();
        await button(page, "Back").tap();
        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      });

      test("Back after a restore goes to Welcome, which no longer offers to bring a library back", async ({
        page,
      }) => {
        await restored(page);

        await button(page, "Back").tap();
        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
        await expect(button(page, "I’ve used Omnileaf before")).toHaveCount(0);
        await button(page, "Get started").tap();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
      });

      test("starts fresh instead, with every step of a new library", async ({
        page,
      }) => {
        await welcomeBack(page);

        await button(page, "Start fresh instead").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(page.getByText(COUNTED_STEPS)).toBeVisible();
        await button(page, "Continue").tap();
        await expect(page.getByText("From your backup")).toHaveCount(0);
        await button(page, "Skip, I’ll add them later").tap();
        await expect(heading(page, "A few choices")).toBeFocused();
        await button(page, "Continue").tap();
        await button(page, "Open my library").tap();

        await expect(page).toHaveURL("/");
        expect(choices).toHaveLength(1);
      });

      test("leaves the sync row out of reach of touch and the keyboard, and says it is unavailable", async ({
        page,
      }) => {
        await welcomeBack(page);
        const sync = page.getByRole("button", {
          name: "Sync with your other devices Coming later",
        });

        await expect(sync).toBeDisabled();
        await sync.tap({ force: true });
        await sync.evaluate((row: HTMLButtonElement) => {
          row.click();
        });
        await expect(heading(page, "Welcome back")).toBeVisible();

        await button(page, "Back").focus();
        await page.keyboard.press("Tab");
        await expect(
          page.getByRole("button", { name: /^Restore a backup file/ }),
        ).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(button(page, "Start fresh instead")).toBeFocused();
      });

      test("tells no number, device or folder name under Screenshot mode", async ({
        page,
      }) => {
        await turnOnScreenshotMode(page);
        await yourBackup(page);

        const facts = page.locator("main dl > div");
        await expect(facts).toHaveText([
          /^\s*Made\s+20 December 2026, 14:02\s*$/u,
          /^\s*Holds\s+Progress, bookmarks, history, categories and tags\s*$/u,
        ]);
        await button(page, "Restore").tap();
        await button(page, "Continue").tap();
        const fromBackup = page.getByRole("region", {
          name: "From your backup",
        });
        await expect(fromBackup.getByRole("listitem")).toHaveCount(2);
        await expect(fromBackup).not.toContainText("Comics");
        await expect(fromBackup).not.toContainText("SD card");
      });
    });

    test.describe("while another file is still being read", () => {
      const reads: { settle: () => void }[] = [];
      let chosen = 0;

      sampleWith({}, (backend) => ({
        ...backend,
        chooseBackup: async () => {
          chosen += 1;
          if (chosen > 1) {
            await new Promise<void>((settle) => {
              reads.push({ settle });
            });
          }
          return backend.chooseBackup();
        },
      }));

      test("turns off both buttons until the other file shows", async ({
        page,
      }) => {
        chosen = 0;
        reads.length = 0;
        await yourBackup(page);

        await button(page, "Choose another file").tap();

        await expect(button(page, "Restore")).toBeDisabled();
        const another = button(page, "Choose another file");
        await expect(another).toHaveAttribute("aria-busy", "true");
        await expect(another).toHaveAttribute("aria-disabled", "true");
        await expect.poll(() => reads.length).toBe(1);
        reads[0]?.settle();
        await expect(button(page, "Restore")).toBeEnabled();
        await expect(another).not.toHaveAttribute("aria-busy", "true");
      });
    });

    test.describe("choosing another file", () => {
      const answers: ("preview" | "cancelled" | "damaged")[] = [];

      sampleWith({}, (backend) => ({
        ...backend,
        chooseBackup: (): ChosenBackup | Promise<ChosenBackup> => {
          switch (answers.shift() ?? "preview") {
            case "preview":
              return backend.chooseBackup();
            case "cancelled":
              return { kind: "cancelled" };
            case "damaged":
              return { kind: "refused", refusal: "damaged" };
          }
        },
      }));

      test("shows the other file in its place, and Back after restoring it goes to Welcome", async ({
        page,
      }) => {
        answers.splice(0);
        await yourBackup(page);

        await button(page, "Choose another file").tap();
        await expect(heading(page, "Your backup")).toBeVisible();
        await button(page, "Restore").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await button(page, "Back").tap();

        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      });

      test("keeps the chosen backup when the picker is left, and it still restores", async ({
        page,
      }) => {
        answers.splice(0, answers.length, "preview", "cancelled");
        await yourBackup(page);

        await button(page, "Choose another file").tap();
        await expect(heading(page, "Your backup")).toBeVisible();
        await button(page, "Restore").tap();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
      });

      test("goes back to Welcome back when the other file is refused", async ({
        page,
      }) => {
        answers.splice(0, answers.length, "preview", "damaged");
        await yourBackup(page);

        await button(page, "Choose another file").tap();

        await expect(
          notice(page, "This backup is damaged and can’t be read."),
        ).toBeVisible();
        await expect(heading(page, "Welcome back")).toBeFocused();
      });
    });

    test.describe("from a backup with a password", () => {
      sampleWith({ restore: "password" });

      test("asks for the password over Welcome back, says a wrong one is wrong, and opens with the right one", async ({
        page,
      }) => {
        await welcomeBack(page);
        await page
          .getByRole("button", { name: /^Restore a backup file/ })
          .tap();
        const dialog = page.getByRole("dialog", {
          name: "This backup has a password",
        });

        await settle(dialog);
        await dialog.getByLabel("Password").fill("not it");
        await button(page, "Open").tap();
        await expect(dialog).toContainText(
          "That password doesn’t open this backup.",
        );
        await dialog.getByLabel("Password").fill(SAMPLE_PASSWORD);
        await button(page, "Open").tap();
        await expect(heading(page, "Your backup")).toBeVisible();
        await button(page, "Restore").tap();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
      });

      test("Cancel and Back leave the password for Welcome back", async ({
        page,
      }) => {
        await welcomeBack(page);
        const restore = page.getByRole("button", {
          name: /^Restore a backup file/,
        });
        const dialog = page.getByRole("dialog", {
          name: "This backup has a password",
        });

        await restore.tap();
        await settle(dialog);
        await dialog.getByRole("button", { name: "Cancel" }).tap();
        await expect(dialog).toBeHidden();
        await restore.tap();
        await expect(dialog).toBeVisible();
        await page.goBack();
        await expect(dialog).toBeHidden();

        await expect(heading(page, "Welcome back")).toBeVisible();
      });
    });

    for (const [restore, words] of [
      ["notbackup", "That file isn’t an Omnileaf backup."],
      ["damaged", "This backup is damaged and can’t be read."],
      [
        "newer",
        "This backup is from a newer Omnileaf. Update the app, then try again.",
      ],
    ] as const) {
      test.describe(`with a refused file: ${restore}`, () => {
        sampleWith({ restore });

        test("says why and stays on Welcome back", async ({ page }) => {
          await welcomeBack(page);

          await page
            .getByRole("button", { name: /^Restore a backup file/ })
            .tap();

          await expect(notice(page, words)).toBeVisible();
          await expect(heading(page, "Welcome back")).toBeVisible();
        });
      });
    }

    test.describe("with a restore that fails", () => {
      sampleWith({ restore: "fails" });

      test("says nothing changed and goes back to where a file is chosen", async ({
        page,
      }) => {
        await yourBackup(page);

        await button(page, "Restore").tap();

        await expect(
          notice(page, "Couldn’t restore. Nothing changed."),
        ).toBeVisible();
        await expect(heading(page, "Welcome back")).toBeFocused();
        await button(page, "Try again").tap();
        await expect(heading(page, "Your backup")).toBeFocused();
      });

      test("takes its notice away with the step it belongs to", async ({
        page,
      }) => {
        await yourBackup(page);
        await button(page, "Restore").tap();
        await expect(button(page, "Try again")).toBeVisible();

        await button(page, "Start fresh instead").tap();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(button(page, "Try again")).toHaveCount(0);
      });
    });

    for (const [restore, words] of [
      ["bookopen", "Close the book you’re reading, then restore."],
      [
        "notkept",
        "Couldn’t keep a copy of your library first. Nothing changed.",
      ],
    ] as const) {
      test.describe(`with a restore refused for now: ${restore}`, () => {
        let restores = 0;

        sampleWith({ restore }, (backend) => ({
          ...backend,
          restoreBackup: (handle) => {
            restores += 1;
            return backend.restoreBackup(handle);
          },
        }));

        test("keeps the backup on Your backup, where it can be restored again", async ({
          page,
        }) => {
          restores = 0;
          await yourBackup(page);

          await button(page, "Restore").tap();

          await expect(notice(page, words)).toBeVisible();
          await expect(heading(page, "Your backup")).toBeVisible();
          await expect(button(page, "Restore")).toBeEnabled();
          await button(page, "Restore").tap();
          await expect.poll(() => restores).toBe(2);
          await expect(heading(page, "Your backup")).toBeVisible();
        });
      });
    }

    test.describe("with a kept backup whose notice offers another try", () => {
      let restores = 0;

      sampleWith({ restore: "notkept" }, (backend) => ({
        ...backend,
        restoreBackup: (handle) => {
          restores += 1;
          return backend.restoreBackup(handle);
        },
      }));

      test("restores the same backup again, and goes with Back", async ({
        page,
      }) => {
        restores = 0;
        await yourBackup(page);
        await button(page, "Restore").tap();
        await button(page, "Try again").tap();
        await expect.poll(() => restores).toBe(2);
        await expect(button(page, "Try again")).toBeVisible();

        const restore = await boxOf(button(page, "Restore"));
        await expect(async () => {
          const card = await boxOf(page.locator("[data-sonner-toast] > div"));
          expect(Math.round(restore.y - (card.y + card.height))).toBe(16);
        }).toPass();

        await button(page, "Back").tap();

        await expect(heading(page, "Welcome back")).toBeFocused();
        await expect(button(page, "Try again")).toHaveCount(0);
      });
    });

    test.describe("with a restore that takes a while", () => {
      sampleWith({ restore: "slow" });

      test("says so on the button and stays put, whatever Back does meanwhile", async ({
        page,
      }) => {
        await yourBackup(page);

        await button(page, "Restore").tap();
        await expect(button(page, "Restoring…")).toBeVisible();
        await expect(button(page, "Choose another file")).toBeDisabled();
        await button(page, "Back").tap();
        await page.goBack();
        await expect(heading(page, "Your backup")).toBeVisible();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
      });
    });

    test.describe("with backups an earlier install left in the home folder", () => {
      sampleWith({ home: "backups" });

      test("restores the newest at the home folder step and goes on to its folders", async ({
        page,
      }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await expect(heading(page, "Backups are here")).toBeVisible();
        const card = page.getByRole("region", { name: "Home folder" });
        await expect(card).toContainText("App storage");
        await expect(card.locator("dl")).toHaveText(
          /^\s*Last backup\s+12 October 2026\s*$/u,
        );
        await expect(page.getByText(COUNTED_STEPS)).toBeVisible();

        await button(page, "Restore the newest").tap();

        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(
          page.getByRole("region", { name: "From your backup" }),
        ).toBeVisible();
        await button(page, "Back").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await button(page, "Back").tap();
        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      });

      test("never comes back to Welcome back once the newest is restored", async ({
        page,
      }) => {
        await welcomeBack(page);
        await button(page, "Start fresh instead").tap();
        await button(page, "Restore the newest").tap();
        await expect(heading(page, LINK_TITLE)).toBeFocused();

        await button(page, "Back").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await button(page, "Back").tap();

        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      });

      test("starts a new library instead, going through every step", async ({
        page,
      }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();

        await button(page, "Start a new library instead").tap();

        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(page.getByText("2 of 3")).toBeVisible();
        await expect(page.getByText("From your backup")).toHaveCount(0);
      });
    });

    test.describe("with the newest left at home taking a while", () => {
      sampleWith({ home: "backups", restore: "slow" });

      test("says so on the button and turns off everything else on the step", async ({
        page,
      }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();

        await button(page, "Restore the newest").tap();

        const restoring = button(page, "Restoring…");
        await expect(restoring).toHaveAttribute("aria-busy", "true");
        await expect(restoring).toHaveAttribute("aria-disabled", "true");
        await expect(
          button(page, "Start a new library instead"),
        ).toBeDisabled();
        await expect(button(page, "Home folder")).toHaveAttribute(
          "aria-disabled",
          "true",
        );
        await expect(heading(page, LINK_TITLE)).toBeFocused();
      });
    });

    test.describe("with the newest left at home unreadable", () => {
      sampleWith({ home: "backups", restore: "slow" }, (backend) => ({
        ...backend,
        chooseHomeBackup: async (unreadable) => ({
          ...(await backend.chooseHomeBackup(unreadable)),
          madeOn: "2026-10-11",
          skippedNewer: true,
        }),
      }));

      test("shows the day of the older one it restores instead, and leaves a notice that says so", async ({
        page,
      }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        const card = page.getByRole("region", { name: "Home folder" });
        await expect(card.locator("dl")).toContainText("12 October 2026");

        await button(page, "Restore the newest").tap();

        await expect(card.locator("dl")).toContainText("11 October 2026");
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(
          notice(
            page,
            "Library restored from 11 October 2026. Newer backups couldn’t be read.",
          ),
        ).toBeVisible();
      });
    });

    for (const [restore, words] of [
      ["damaged", NONE_READABLE],
      [
        "newer",
        "This backup is from a newer Omnileaf. Update the app, then try again.",
      ],
    ] as const) {
      test.describe(`with no readable backup left at home: ${restore}`, () => {
        sampleWith({ home: "backups", restore });

        test("takes the offer away, says so once and offers a file until the step is left", async ({
          page,
        }) => {
          await noneReadable(page, words);

          await expect(notice(page, words)).toHaveCount(1);
          await expect(button(page, "Restore the newest")).toHaveCount(0);
          await button(page, "Continue").tap();
          await expect(heading(page, LINK_TITLE)).toBeFocused();
          await expect(button(page, "Choose a file")).toHaveCount(0);
        });
      });
    }

    test.describe("choosing a file when no backup at home is readable", () => {
      const files = { answer: "cancelled" as "cancelled" | "refused" | "file" };
      const reading = new HeldRead();

      sampleWith({ home: "backups" }, (backend) => ({
        ...backend,
        chooseHomeBackup: () => ({
          file: NEWEST_FILE,
          madeOn: "2026-10-12",
          skippedNewer: false,
          chosen: { kind: "refused", refusal: "damaged" },
        }),
        chooseBackup: async (): Promise<ChosenBackup> => {
          await reading.held();
          switch (files.answer) {
            case "cancelled":
              return { kind: "cancelled" };
            case "refused":
              return { kind: "refused", refusal: "notABackup" };
            case "file":
              return backend.chooseBackup();
          }
        },
      }));

      for (const [answer, ending] of [
        ["cancelled", "the picker is left"],
        ["refused", "the file is refused"],
      ] as const) {
        test(`offers a file again when ${ending}`, async ({ page }) => {
          files.answer = answer;
          reading.forget();
          await noneReadable(page, NONE_READABLE);
          const offer = button(page, "Choose a file");

          await offer.press("Enter");
          await expect(offer).toHaveCount(0);
          await reading.finish();

          if (answer === "refused") {
            await notice(page, "That file isn’t an Omnileaf backup.")
              .getByRole("button", { name: "Dismiss" })
              .press("Enter");
          }
          await expect(offer).toBeVisible();
          await expect(heading(page, HOME_TITLE)).toBeVisible();
          files.answer = "file";
          reading.forget();
          await offer.press("Enter");
          await reading.finish();
          await expect(heading(page, "Your backup")).toBeFocused();
        });
      }

      test("shows the file being read, then restores it and leaves only the steps ahead", async ({
        page,
      }) => {
        files.answer = "file";
        reading.forget();
        await noneReadable(page, NONE_READABLE);

        await button(page, "Choose a file").press("Enter");

        const on = button(page, "Continue");
        await expect(on).toHaveAttribute("aria-busy", "true");
        await expect(on).toHaveAttribute("aria-disabled", "true");
        await expect(button(page, "Home folder")).toHaveAttribute(
          "aria-disabled",
          "true",
        );
        await reading.finish();
        await expect(heading(page, "Your backup")).toBeFocused();
        await button(page, "Restore").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(button(page, "Continue")).toBeEnabled();
        await expect(button(page, "Choose a file")).toHaveCount(0);
        await button(page, "Back").tap();
        await expect(heading(page, "Welcome to Omnileaf")).toBeFocused();
      });
    });

    test.describe("with the page loaded again during the restore", () => {
      const restoring = new HeldRead();
      const answer: { outcome: "failed" | "restored" } = { outcome: "failed" };
      /** The page asks what was restored just before the restore ends. */
      const firstLook = { isStale: false };
      let work = new FakeBackupWork();

      sampleWith({}, (backend) => {
        const tracked = () =>
          work.tracking({
            ...backend,
            restoreBackup: async (handle) => {
              await restoring.held();
              return answer.outcome === "failed"
                ? { kind: "failed" }
                : backend.restoreBackup(handle);
            },
          });
        return {
          ...backend,
          foldersToLink: async () => {
            const folders = await backend.foldersToLink();
            const { isStale } = firstLook;
            firstLook.isStale = false;
            return isStale ? { ...folders, restored: false } : folders;
          },
          chooseBackup: () => tracked().chooseBackup(),
          restoreBackup: (handle) => tracked().restoreBackup(handle),
          backupWork: () => work.commands.backupWork(),
          takeBackupResult: (id) => work.commands.takeBackupResult(id),
        };
      });

      test.beforeEach(({ page }) => {
        restoring.forget();
        firstLook.isStale = false;
        work = new FakeBackupWork(async (list) => {
          await emitFakeEvent(page, "backup-work-changed", list).catch(
            () => undefined,
          );
        });
      });

      test("says that it failed, on the step where a backup can be chosen again", async ({
        page,
      }) => {
        answer.outcome = "failed";
        await yourBackup(page);
        await button(page, "Restore").tap();
        await expect(button(page, "Restoring…")).toBeVisible();
        await page.reload();
        await expect(button(page, "Restoring…")).toBeVisible();

        await restoring.finish();

        await expect(
          notice(page, "Couldn’t restore. Nothing changed."),
        ).toBeVisible();
        await expect(heading(page, "Welcome back")).toBeVisible();
        await notice(page, "Couldn’t restore. Nothing changed.")
          .getByRole("button", { name: "Try again" })
          .tap();
        await expect(heading(page, "Your backup")).toBeFocused();
      });

      test("goes on to the home folder when it ended before the page asked about it", async ({
        page,
      }) => {
        answer.outcome = "restored";
        await yourBackup(page);
        await button(page, "Restore").tap();
        await expect(button(page, "Restoring…")).toBeVisible();
        await page.goto("about:blank");
        await restoring.finish();
        await expect
          .poll(() => work.commands.backupWork().works[0]?.outcome?.kind)
          .toBe("restoreEnded");
        firstLook.isStale = true;

        await page.goto("/first-launch");

        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(heading(page, HOME_TITLE)).toBeVisible();
      });
    });

    test.describe("with another home folder picked after an unreadable one", () => {
      const home = { moves: 0 };

      sampleWith({ home: "backups", homepick: "empty" }, (backend) => ({
        ...backend,
        moveHomeFolder: async () => {
          home.moves += 1;
          return backend.moveHomeFolder();
        },
        rescanLibraryFolder: rescanning((id) => ({
          id,
          name: "Folder",
          outcome: {
            kind: "rescanned",
            added: 0,
            updated: 0,
            moved: 0,
            removed: 0,
            unreadableBooks: 0,
            unsupportedBooks: 0,
            unreadableFolders: 0,
          },
        })),
        chooseHomeBackup: async (unreadable) =>
          home.moves > 0
            ? backend.chooseHomeBackup(unreadable)
            : {
                file: NEWEST_FILE,
                madeOn: "2026-10-12",
                skippedNewer: false,
                chosen: { kind: "refused", refusal: "damaged" },
              },
      }));

      test("takes the first folder's notice away and says the library was restored", async ({
        page,
      }) => {
        home.moves = 0;
        await noneReadable(page, NONE_READABLE);

        await button(page, "Home folder").tap();
        await expect(heading(page, "Backups are here")).toBeFocused();
        await expect(notice(page, NONE_READABLE)).toHaveCount(0);
        await button(page, "Restore the newest").tap();

        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(notice(page, "Library restored")).toBeVisible();
        await expect(button(page, "Choose a file")).toHaveCount(0);
      });
    });

    test.describe("with the newest left at home still being read", () => {
      const reading = new HeldRead();

      sampleWith({ home: "backups" }, (backend) => ({
        ...backend,
        chooseHomeBackup: async (unreadable) => {
          await reading.held();
          return backend.chooseHomeBackup(unreadable);
        },
      }));

      test("stays on the step whatever Back does, and restores it", async ({
        page,
      }) => {
        reading.forget();
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();
        await expect(button(page, "Restoring…")).toBeVisible();

        await button(page, "Back").tap();
        await page.goBack();

        await expect(heading(page, "Backups are here")).toBeVisible();
        await reading.finish();
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await button(page, "Back").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();
      });
    });

    test.describe("with a sealed copy as the newest left at home", () => {
      sampleWith({ home: "backups", restore: "password" });

      test("asks for its password, then restores it", async ({ page }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();

        const dialog = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(dialog);
        await dialog.getByLabel("Password").fill(SAMPLE_PASSWORD);
        await button(page, "Open").tap();

        await expect(heading(page, LINK_TITLE)).toBeFocused();
      });
    });

    test.describe("with sealed copies at home damaged under their password", () => {
      const home = { days: [] as string[] };

      sampleWith({ home: "backups", restore: "password" }, (backend) => {
        let opening = "";
        return {
          ...backend,
          chooseHomeBackup: async (unreadable) => {
            const day = home.days.find(
              (left) => !unreadable.some((file) => file.includes(left)),
            );
            if (day === undefined) {
              return {
                file: null,
                madeOn: null,
                skippedNewer: false,
                chosen: { kind: "refused", refusal: "unreadable" },
              };
            }
            opening = day;
            return {
              ...(await backend.chooseHomeBackup([])),
              file: `omnileaf-${day}-0900.omnileaf-backup`,
              madeOn: day,
              skippedNewer: unreadable.length > 0,
            };
          },
          openSealedBackup: (handle, password) =>
            password === SAMPLE_PASSWORD && opening !== READABLE_DAY
              ? { kind: "refused", refusal: "damaged" }
              : backend.openSealedBackup(handle, password),
        };
      });

      async function givePassword(page: Page, password: string): Promise<void> {
        const dialog = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await settle(dialog);
        await dialog.getByLabel("Password").fill(password);
        await dialog.getByRole("button", { name: "Open", exact: true }).tap();
      }

      async function restoreNewest(page: Page): Promise<void> {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();
      }

      test("says so, asks for the next one's password and restores that one", async ({
        page,
      }) => {
        home.days = ["2026-10-12", READABLE_DAY];
        await restoreNewest(page);

        await givePassword(page, "another password");
        await expect(
          page.getByText("That password doesn’t open this backup."),
        ).toBeVisible();
        await givePassword(page, SAMPLE_PASSWORD);

        await expect(notice(page, DAMAGED)).toBeVisible();
        const next = page.getByRole("dialog", {
          name: "This backup has a password",
        });
        await expect(next.getByLabel("Password")).toHaveValue("");
        await givePassword(page, SAMPLE_PASSWORD);
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(
          notice(
            page,
            "Library restored from 11 October 2026. Newer backups couldn’t be read.",
          ),
        ).toBeVisible();
        await expect(notice(page, DAMAGED)).toHaveCount(0);
      });

      test("offers a file once none is left, and says so once", async ({
        page,
      }) => {
        home.days = ["2026-10-12"];
        await restoreNewest(page);

        await givePassword(page, SAMPLE_PASSWORD);

        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(notice(page, NONE_READABLE)).toBeVisible();
        await expect(button(page, "Choose a file")).toBeVisible();
        await expect(notice(page, DAMAGED)).toHaveCount(0);
        await expect(button(page, "Restore the newest")).toHaveCount(0);
      });
    });

    test.describe("with the newest left at home failing to restore", () => {
      sampleWith({ home: "backups", restore: "fails" });

      test("says nothing changed and stays on the step", async ({ page }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Restore the newest").tap();

        await expect(
          notice(page, "Couldn’t restore. Nothing changed."),
        ).toBeVisible();
        await expect(heading(page, "Backups are here")).toBeVisible();
        await expect(button(page, "Restore the newest")).toBeEnabled();
        await expect(button(page, "Try again")).toBeVisible();

        await button(page, "Start a new library instead").tap();
        await expect(heading(page, LINK_TITLE)).toBeFocused();
        await expect(button(page, "Try again")).toHaveCount(0);
      });
    });

    test.describe("with a picked home folder that holds backups", () => {
      let hasMoved = false;

      sampleWith({ homepick: "empty", home: "backups" }, (backend) => ({
        ...backend,
        moveHomeFolder: async () => {
          hasMoved = true;
          return backend.moveHomeFolder();
        },
        homeBackupMadeOn: () => (hasMoved ? backend.homeBackupMadeOn() : null),
      }));

      test("finds them once the folder is chosen", async ({ page }) => {
        hasMoved = false;
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await expect(heading(page, HOME_TITLE)).toBeFocused();

        await button(page, "Home folder").tap();

        await expect(heading(page, "Backups are here")).toBeFocused();
      });
    });

    test.describe("reopened after a restore", () => {
      const pickedFrom: (FolderToLink | null)[] = [];
      sampleWith({ home: "backups" }, (backend) => ({
        ...backend,
        addLibraryFolder: (_, linkedBefore) => {
          pickedFrom.push(linkedBefore);
          return null;
        },
        foldersToLink: () => ({
          restored: true,
          folders: [{ name: "Comics", place: "Internal storage" }],
          putOff: false,
        }),
      }));

      test("goes on from the home folder step, with the backup's folders next and no choices", async ({
        page,
      }) => {
        await page.goto("/first-launch");

        await expect(heading(page, HOME_TITLE)).toBeVisible();
        await button(page, "Continue").tap();
        await expect(
          page.getByRole("button", { name: "Link Comics" }),
        ).toBeVisible();
        await button(page, "Skip, I’ll add them later").tap();
        await expect(button(page, "Open my library")).toBeVisible();
        await button(page, "Open my library").tap();
        await expect(page).toHaveURL("/");
      });

      test("opens the picker where a folder of the backup was", async ({
        page,
      }) => {
        pickedFrom.length = 0;
        await page.goto("/first-launch");
        await button(page, "Continue").tap();

        await page.getByRole("button", { name: "Link Comics" }).tap();
        await page
          .getByRole("alertdialog", { name: "Pick a folder" })
          .getByRole("button", { name: "Continue" })
          .tap();

        await expect
          .poll(() => pickedFrom)
          .toEqual([{ name: "Comics", place: "Internal storage" }]);
      });
    });

    test.describe("over a library that already hides 18+ series", () => {
      const treatments: string[] = [];

      sampleWith({}, (backend) => ({
        ...backend,
        libraryAdultContent: () => ({
          treatment: "hide",
          countsAgeRatings: true,
        }),
        setLibraryAdultContent: ({ treatment }) => {
          treatments.push(treatment);
          return null;
        },
      }));

      test("starts the choice from the library's own and keeps it", async ({
        page,
      }) => {
        treatments.length = 0;
        await page.goto("/first-launch");
        await button(page, "Get started").tap();
        await button(page, "Continue").tap();
        await button(page, "Skip, I’ll add them later").tap();

        await expect(page.getByRole("radio", { name: "Hide" })).toBeChecked();
        await button(page, "Continue").tap();

        await expect(button(page, "Open my library")).toBeVisible();
        expect(treatments).toEqual(["hide"]);
      });
    });

    test.describe("when the home folder can't be looked in", () => {
      sampleWith({ home: "backups" }, (backend) => ({
        ...backend,
        homeBackupMadeOn: () => {
          throw new CommandFailure({
            code: "backupsUnavailable",
            message: "the sample can't look in the home folder",
          });
        },
      }));

      test("shows the step as for a new library", async ({ page }) => {
        await page.goto("/first-launch");
        await button(page, "Get started").tap();

        await expect(heading(page, HOME_TITLE)).toBeFocused();
        await expect(button(page, "Continue")).toBeVisible();
      });
    });
  },
);

test.describe(
  "the first launch anywhere but an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: { ...DEFAULT_BACKEND, firstLaunchFinished: () => false },
    });

    test("offers no way to bring a library back", async ({
      page,
      platform,
    }) => {
      test.skip(platform === "android", "Android phones restore a backup");
      await page.goto("/first-launch");

      await expect(button(page, "Get started")).toBeVisible();
      await expect(page.getByText("I’ve used Omnileaf before")).toHaveCount(0);
      await button(page, "Get started").click();
      await button(page, "Continue").click();

      await expect(heading(page, LINK_TITLE)).toBeVisible();
      await expect(page.getByText("2 of 3")).toBeVisible();
      await expect(page.getByText("From your backup")).toHaveCount(0);
    });
  },
);
