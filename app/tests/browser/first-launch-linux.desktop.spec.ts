import type { Locator, Page } from "@playwright/test";

import type { FoundLibrary } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { folderRow, goToStep } from "./first-launch-steps.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";

const HOME_STEP = 1;
const LINK_STEP = 2;
const CHOICES_STEP = 3;
const READY_STEP = 4;
const CARD_WIDTH = 600;
const CARD_PADDING = 36;
const CARD_RADIUS = "26px";
const LIST_RADIUS = "18px";
const LARGE_TEXT_SCALE = 1.3;
const NARROW = { width: 480, height: 800 };
const FOUND: FoundLibrary = {
  series: 212,
  books: 38,
  lastBackupAtMs: Date.UTC(2026, 9, 12, 9),
};
const HOME = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
} as const;
const COMICS = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
} as const;
const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  firstLaunchFinished: () => false,
  libraryFolders: () => ({ folders: [HOME, COMICS], next: null }),
};

test.use({ platform: "linux", backend: BACKEND });

function card(page: Page): Locator {
  return page.getByRole("main").locator("xpath=..");
}

function choice(page: Page, name: string): Locator {
  return page.getByRole("radiogroup", { name });
}

function button(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

async function expectRuledList(list: Locator): Promise<void> {
  await expect(list).toHaveCSS("border-top-left-radius", LIST_RADIUS);
  await expect(list).toHaveCSS("border-top-width", "1px");
  await expect(list).toHaveCSS("box-shadow", "none");
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`lifts the card off the window as a dialog, in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await goToStep(page, HOME_STEP);

    await expect(card(page)).toHaveCSS("border-top-left-radius", CARD_RADIUS);
    await expect(card(page)).toHaveCSS("border-top-width", "0px");
    const [shown, drawn] = await card(page).evaluate((element) => {
      const sample = document.createElement("div");
      sample.style.boxShadow = "var(--dialog-shadow)";
      element.append(sample);
      const shadows = [element, sample].map(
        (one) => getComputedStyle(one).boxShadow,
      );
      sample.remove();
      return shadows;
    });
    expect(drawn).not.toBe("none");
    expect(shown).toContain(drawn);
  });
}

for (const name of ["Appearance", "18+ covers"]) {
  test(`fills the card with the ${name} choice under a heading in the text colour`, async ({
    page,
  }) => {
    await goToStep(page, CHOICES_STEP);
    const heading = page.getByRole("heading", { level: 2, name });

    expect((await boxOf(choice(page, name))).width).toBe(
      CARD_WIDTH - 2 * CARD_PADDING,
    );
    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS("font-weight", "600");
    await expect(heading).toHaveCSS(
      "color",
      await tokenColour(page, "--color-foreground"),
    );
  });
}

test("rules the switches off in a list with less round corners than the card", async ({
  page,
}) => {
  await goToStep(page, CHOICES_STEP);

  await expectRuledList(
    page
      .getByRole("region", { name: "Learn my reading speed" })
      .locator("xpath=.."),
  );
});

test("draws the home folder as the other lists", async ({ page }) => {
  await goToStep(page, HOME_STEP);

  await expectRuledList(page.getByRole("region", { name: "Home folder" }));
});

test.describe("a folder that couldn't be read", () => {
  const unread = { ...COMICS, isAvailable: false };

  test.use({
    backend: {
      ...BACKEND,
      libraryFolders: () => ({
        folders: [HOME, unread],
        next: null,
      }),
      missingLibraryFolders: () => [
        {
          folder: unread,
          problem: { kind: "missing" },
          hiddenSeries: null,
          isShownAnyway: false,
        },
      ],
    },
  });

  test("says so under its path once setting up is finished", async ({
    page,
  }) => {
    await goToStep(page, READY_STEP);
    const row = folderRow(page, COMICS.name);

    await expect(row).toContainText(COMICS.location);
    await expect(row.getByText("Couldn’t be read")).toBeVisible();
    await expect(row).not.toContainText("Not available");
  });
});

test.describe("a library already in the home folder", () => {
  test.use({ backend: { ...BACKEND, foundLibrary: () => FOUND } });

  test("draws it as the other lists, over the same buttons", async ({
    page,
  }) => {
    await goToStep(page, HOME_STEP);

    await expectRuledList(page.getByRole("region", { name: "Home folder" }));
    expect((await boxOf(button(page, "Back"))).height).toBe(36);
    expect((await boxOf(button(page, "Use this library"))).height).toBe(40);
  });
});

for (const [name, step] of [
  ["linked", LINK_STEP],
  ["finished", READY_STEP],
] as const) {
  test(`draws the folders of the ${name} step as the other lists`, async ({
    page,
  }) => {
    await goToStep(page, step);

    await expectRuledList(
      page.getByRole("region", { name: "Folders" }).getByRole("list"),
    );
  });
}

test("lines its folders up with the other lists, under Add a folder in the accent", async ({
  page,
}) => {
  await goToStep(page, LINK_STEP);
  const folders = page.getByRole("region", { name: "Folders" });
  const list = await boxOf(folders.getByRole("list"));
  const icon = folders.getByRole("listitem").locator("svg").first();
  const accent = await tokenColour(page, "--color-accent");

  expect((await boxOf(icon)).width).toBe(16);
  expect((await boxOf(icon.locator("xpath=.."))).x - list.x).toBe(15);
  await expect(button(page, "Add a folder")).toHaveCSS("color", accent);
  await expect(button(page, "Add a folder")).toHaveCSS(
    "border-top-color",
    accent,
  );
});

test("keeps Back smaller than the button that goes on", async ({ page }) => {
  await goToStep(page, CHOICES_STEP);
  const back = button(page, "Back");
  const next = button(page, "Continue");

  expect((await boxOf(back)).height).toBe(36);
  expect((await boxOf(next)).height).toBe(40);
  await expect(back).toHaveCSS("padding-inline-start", "12px");
  await expect(next).toHaveCSS("padding-inline-start", "12px");
  await expect(next).toHaveCSS("font-weight", "500");
});

test("fills a narrow window with the choices, nothing cut at large text", async ({
  page,
}) => {
  await page.setViewportSize(NARROW);
  await setTextScale(page, LARGE_TEXT_SCALE);
  await goToStep(page, CHOICES_STEP);

  const [appearance, covers] = await Promise.all([
    boxOf(choice(page, "Appearance")),
    boxOf(choice(page, "18+ covers")),
  ]);

  expect(appearance.width).toBe(covers.width);
  expect(appearance.width).toBeGreaterThan(NARROW.width - 2 * CARD_PADDING);
  expect(await sidewaysOverflow(page)).toEqual([]);
});
