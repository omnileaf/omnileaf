import type { Locator, Page } from "@playwright/test";

import { brokenWords } from "./broken-words.ts";
import {
  accessibilityViolations,
  expect,
  isUncovered,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";
import { drawInTheStandIn } from "./stand-in-font.ts";

interface ChoicePage {
  readonly name: string;
  readonly from: { readonly name: string; readonly path: string };
  readonly path: string;
  readonly choices: readonly string[];
  readonly chosen: string;
  readonly next: string;
  readonly isRowOnPhoneOnly?: boolean;
}

const CHOICE_PAGES: readonly ChoicePage[] = [
  {
    name: "The library opens on",
    from: { name: "Library tabs", path: "/settings/library/tabs" },
    path: "/settings/library/tabs/opens-on",
    choices: [
      "The tab used last",
      "All",
      "Reading",
      "Manga",
      "Comics",
      "Plan to read",
      "Favourites",
      "Seinen",
      "Sea stories",
    ],
    chosen: "The tab used last",
    next: "Plan to read",
    isRowOnPhoneOnly: true,
  },
  {
    name: "Reading mode",
    from: { name: "Reader", path: "/settings/reading" },
    path: "/settings/reading/reading-mode",
    choices: ["Automatic", "Left to right", "Right to left", "Long strip"],
    chosen: "Automatic",
    next: "Right to left",
  },
  {
    name: "Tap zones",
    from: { name: "Reader", path: "/settings/reading" },
    path: "/settings/reading/tap-zones",
    choices: ["Edges", "L shape", "Left hand", "Right hand", "Custom", "Off"],
    chosen: "Edges",
    next: "L shape",
  },
  {
    name: "Keep Undo for",
    from: { name: "Advanced", path: "/settings/advanced" },
    path: "/settings/advanced/keep-undo",
    choices: ["5 seconds", "10 seconds", "20 seconds", "30 seconds"],
    chosen: "10 seconds",
    next: "30 seconds",
  },
  {
    name: "Turn off after",
    from: {
      name: "Screenshot mode",
      path: "/settings/privacy/screenshot-mode",
    },
    path: "/settings/privacy/screenshot-mode/turn-off-after",
    choices: ["1 hour", "Never"],
    chosen: "1 hour",
    next: "Never",
  },
];
const SHORT_PHONE = { width: 390, height: 420 };
const NARROW_PHONE = { width: 320, height: 640 };

function valueRow(page: Page, name: string, value: string): Locator {
  return page.getByRole("link", { name: `${name} ${value}`, exact: true });
}

function choice(page: Page, name: string): Locator {
  return page.getByRole("radio", { name, exact: true });
}

function scrolledTo(page: Page): Promise<number> {
  return page.getByRole("main").evaluate((main) => main.scrollTop);
}

test.describe("a setting's choice page", { tag: "@native" }, () => {
  test.use({ backend: sampleLibraryOn("ios") });
  testOnlyInItsWebview("ios");

  for (const {
    name,
    from,
    path,
    choices,
    chosen,
    next,
    isRowOnPhoneOnly = false,
  } of CHOICE_PAGES) {
    test(`opens ${name} from a row that says its value, and takes the choice at once`, async ({
      page,
    }) => {
      test.skip(
        isRowOnPhoneOnly && viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "an iPad sets it in place",
      );
      await page.goto(from.path);
      await expect(page.getByRole("combobox", { name })).toHaveCount(0);
      await valueRow(page, name, chosen).click();

      await expect(page).toHaveURL(path);
      await expect(
        page.getByRole("heading", { level: 1, name, exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("radiogroup", { name })).toBeVisible();
      await expect(page.getByRole("radio")).toHaveCount(choices.length);
      for (const label of choices) {
        await expect(choice(page, label)).toBeVisible();
      }
      await expect(choice(page, chosen)).toBeChecked();

      await choice(page, next).click();
      await expect(choice(page, next)).toBeChecked();
      await expect(page).toHaveURL(path);
      await page.getByRole("link", { name: `Back to ${from.name}` }).click();

      await expect(page).toHaveURL(from.path);
      await expect(valueRow(page, name, next)).toBeVisible();
      await page.reload();
      await expect(valueRow(page, name, next)).toBeVisible();
    });

    test(`cuts no word of ${name} at the largest text on a narrow phone`, async ({
      page,
    }) => {
      await page.setViewportSize(NARROW_PHONE);
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto(path);
      await drawInTheStandIn(page);
      await expect(choice(page, chosen)).toBeVisible();

      expect(await sidewaysOverflow(page)).toEqual([]);
      expect(await brokenWords(page.getByRole("main"))).toEqual([]);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`keeps ${name} readable in ${colorScheme} high contrast`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme, contrast: "more" });
        await page.goto(path);
        await expect(choice(page, chosen)).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  }

  test("goes back to the row it came from, where the page was scrolled to", async ({
    page,
  }) => {
    await page.setViewportSize(SHORT_PHONE);
    await page.goto("/settings/advanced");
    const row = valueRow(page, "Keep Undo for", "10 seconds");
    await row.evaluate((link) => {
      link.scrollIntoView({ block: "center" });
    });
    await expect.poll(() => scrolledTo(page)).toBeGreaterThan(0);
    const left = await scrolledTo(page);

    await row.click();
    await choice(page, "5 seconds").click();
    await page.getByRole("link", { name: "Back to Advanced" }).click();

    const changed = valueRow(page, "Keep Undo for", "5 seconds");
    await expect(changed).toBeVisible();
    await expect.poll(() => scrolledTo(page)).toBeCloseTo(left, 0);
    await expect.poll(() => isUncovered(changed)).toBe(true);
  });

  test("goes back to where Library tabs was scrolled to", async ({ page }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "an iPad sets it in place",
    );
    await page.setViewportSize(SHORT_PHONE);
    await page.goto("/settings/library/tabs");
    const row = page.getByRole("link", { name: /^The library opens on/ });
    await row.evaluate((link) => {
      link.scrollIntoView({ block: "center" });
    });
    await expect.poll(() => scrolledTo(page)).toBeGreaterThan(0);
    const left = await scrolledTo(page);

    await row.click();
    await page.getByRole("link", { name: "Back to Library tabs" }).click();

    await expect(row).toBeVisible();
    await expect.poll(() => scrolledTo(page)).toBeCloseTo(left, 0);
  });

  test("tells how Automatic picks under its own choice", async ({ page }) => {
    await page.goto("/settings/reading/reading-mode");

    await expect(choice(page, "Automatic")).toHaveAccessibleDescription(
      /^Picks paged or long strip/,
    );
  });

  test("keeps the tap guide, its replay and the custom zones with the tap zones", async ({
    page,
  }) => {
    await page.goto("/settings/reading/tap-zones");
    const guide = page.getByRole("switch", { name: "Tap guide" });
    const preview = page.getByRole("list", { name: "Tap zone preview" });

    await expect(guide).toBeChecked();
    await guide.click();
    await expect(guide).not.toBeChecked();
    await page.getByRole("button", { name: "Replay the tap guide" }).click();
    await expect(
      page.getByText("The guide will show the next time you open a book."),
    ).toBeVisible();
    await expect(preview).toHaveCount(0);

    await choice(page, "Custom").click();

    await expect(preview).toBeVisible();
    await expect(page.getByRole("combobox")).toHaveCount(3);
  });
});
