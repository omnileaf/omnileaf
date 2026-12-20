import type { Locator, Page } from "@playwright/test";

import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import { expect, test as base } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const EMPTIED = "Sample Archive";
const SHOW = /^(Show the folder|Show in folder), Sample Archive$/u;

const shown: string[] = [];

const test = base.extend<{ isRefused: boolean }>({
  isRefused: [false, { option: true }],
  backend: async ({ platform, isRefused }, use) => {
    const sample: FakeBackend = sampleLibraryOn(platform ?? "linux", {
      folders: "trouble",
    });
    await use({
      ...sample,
      showLibraryFolderInFileManager: (id) => {
        shown.push(id);
        if (isRefused) {
          throw new CommandFailure({
            code: "fileManagerUnavailable",
            message: "no such folder",
          });
        }
        return null;
      },
    });
  },
});

function card(page: Page): Locator {
  return page.getByRole("status").filter({
    has: page.getByRole("heading", { name: `${EMPTIED} looks empty` }),
  });
}

async function openSettings(page: Page): Promise<Locator> {
  await page.goto("/settings/library");
  const shown = card(page);
  await expect(shown).toBeVisible();
  return shown;
}

test.describe("a folder that looks empty", { tag: "@native" }, () => {
  test.beforeEach(() => {
    shown.length = 0;
  });

  test("offers only Show the folder on an Android phone, with the drawn sentence", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "the Android phone's card");
    const shown = await openSettings(page);

    await expect(shown.getByRole("button")).toHaveText(["Show the folder"]);
    await expect(
      shown.getByRole("button", { name: `Show the folder, ${EMPTIED}` }),
    ).toBeVisible();
    await expect(shown).toContainText(
      "Its series are hidden until its books are back. It may have moved, or its drive isn’t connected.",
    );
  });

  test("keeps Remove its books and Rescan before Show where the look still has them", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform === "android" || platform === "ios",
      "the Android phone draws one button and iPhone keeps its own card",
    );
    const shown = await openSettings(page);

    await expect(shown.getByRole("button")).toHaveText([
      "Remove its books",
      "Rescan",
      "Show in folder",
    ]);
  });

  test("keeps the iPhone's card as it was", async ({ page, platform }) => {
    test.skip(platform !== "ios", "the iPhone's own card");
    const shown = await openSettings(page);

    await expect(shown.getByRole("button")).toHaveText([
      "Remove its books",
      "Rescan",
    ]);
  });

  test("shows the folder in the file manager and keeps focus on the button", async ({
    page,
    platform,
  }) => {
    test.skip(platform === "ios", "iPhone offers no Show");
    const show = (await openSettings(page)).getByRole("button", {
      name: SHOW,
    });

    await show.click();

    await expect.poll(() => shown.length).toBe(1);
    await expect(show).toBeFocused();
    await expect(card(page)).toBeVisible();
  });

  test.describe("when the folder cannot be opened", () => {
    test.use({ isRefused: true });

    test("says so and keeps the card", async ({ page, platform }) => {
      test.skip(platform === "ios", "iPhone offers no Show");
      const show = (await openSettings(page)).getByRole("button", {
        name: SHOW,
      });

      await show.click();

      await expect(
        page.getByText(
          `Couldn’t open ${EMPTIED}. It may have moved, or its drive isn’t connected.`,
        ),
      ).toBeVisible();
      await expect(card(page)).toBeVisible();
      await expect(show).toBeFocused();
    });
  });

  test("leaves the folder's row to remove it, which says its files stay", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "the Android phone's card has no Remove");
    await openSettings(page);

    await page.getByRole("button", { name: `Remove ${EMPTIED}` }).click();

    await expect(page.getByText(`${EMPTIED} removed`)).toBeVisible();
    await expect(
      page.getByText(
        "Its books left your library. Its files stay where they are.",
      ),
    ).toBeVisible();
  });
});
