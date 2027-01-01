import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, test } from "./fixtures.ts";

const GROUP_GAP_PX = 24;
const INTRO_GAP_PX = 8;

function cards(page: Page): Locator[] {
  return [
    page
      .getByRole("combobox", { name: "Reading mode", exact: true })
      .locator("xpath=ancestor::section[1]"),
    page.getByRole("region", { name: "Tap zones" }),
    page.getByRole("region", { name: "End of a book" }),
    page.getByRole("region", { name: "Smart features" }),
  ];
}

async function fontSizeOf(element: Locator): Promise<string> {
  return element.evaluate((node) => getComputedStyle(node).fontSize);
}

test("shows up next at the end of a book until Skip Up next is turned on, and remembers it", async ({
  page,
}) => {
  await page.goto("/settings/reading");
  const skip = page.getByRole("switch", { name: "Skip Up next" });
  await expect(skip).not.toBeChecked();

  await skip.click();
  await page.reload();

  await expect(
    page.getByRole("switch", { name: "Skip Up next" }),
  ).toBeChecked();
});

test("lists Reader among the settings sections and titles its page Reader", async ({
  page,
}) => {
  await page.goto("/settings");

  await page
    .getByRole("link", { name: /^Reader/ })
    .first()
    .click();

  await expect(page).toHaveURL(/\/settings\/reading$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Reader" }),
  ).toBeVisible();
});

test(
  "describes the reading mode select with how Automatic picks a mode",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform === "android", "Android's choice dialog");
    test.skip(platform === "ios", "the iPhone's choice page");
    await page.goto("/settings/reading");

    const mode = page.getByRole("combobox", {
      name: "Reading mode",
      exact: true,
    });

    await expect(mode).toHaveAccessibleDescription(
      "Automatic picks paged or long strip from the details and the pages.",
    );
  },
);

test("sets its cards 24px apart, the first 8px under the intro", async ({
  page,
}) => {
  await page.goto("/settings/reading");
  const intro = await boxOf(
    page.getByText(
      "For every series, unless its book, its folder or the reader says otherwise.",
    ),
  );
  const boxes = await Promise.all(cards(page).map((card) => boxOf(card)));

  const gaps: number[] = [];
  let above = intro;
  for (const box of boxes) {
    gaps.push(Math.round(box.y - (above.y + above.height)));
    above = box;
  }
  expect(gaps).toEqual([
    INTRO_GAP_PX,
    GROUP_GAP_PX,
    GROUP_GAP_PX,
    GROUP_GAP_PX,
  ]);
});

test("sets Smart features in the same type as the cards above it", async ({
  page,
}) => {
  await page.goto("/settings/reading");

  expect(
    await fontSizeOf(page.getByRole("heading", { name: "Smart features" })),
  ).toBe(
    await fontSizeOf(page.getByRole("heading", { name: "End of a book" })),
  );
  expect(
    await fontSizeOf(
      page
        .getByRole("region", { name: "Smart features" })
        .getByText("Learn my reading speed"),
    ),
  ).toBe(await fontSizeOf(page.getByText("Skip Up next", { exact: true })));
});

test("stretches the tap zones across their card", async ({ page }) => {
  await page.goto("/settings/reading");
  const inside = await page
    .getByRole("region", { name: "Tap zones" })
    .evaluate((card) => {
      const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(card);
      return (
        card.clientWidth -
        Number.parseFloat(paddingInlineStart) -
        Number.parseFloat(paddingInlineEnd)
      );
    });
  const zones = await boxOf(
    page.getByRole("radiogroup", { name: "Tap zones" }),
  );

  expect(zones.width).toBeGreaterThan(inside * 0.99);
});
