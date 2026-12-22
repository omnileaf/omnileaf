import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  selectByLongPress,
  setTextScale,
  settle,
  LARGEST_TEXT_SCALE,
  testOnlyInItsWebview,
  test,
} from "./fixtures.ts";
import { sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(12);
const REVEAL = "library-selection-reveal";

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
  },
});

function series(page: Page): Locator {
  return page.getByRole("list", { name: "Series" });
}

async function watchReveals(page: Page): Promise<void> {
  await page.evaluate((name) => {
    document.addEventListener("animationstart", (event) => {
      if (event.animationName === name) {
        const root = document.documentElement;
        root.dataset.checkedOnReveal = String(
          document.querySelectorAll('[role="checkbox"][aria-checked="true"]')
            .length,
        );
        root.dataset.selectionReveals = String(
          Number(root.dataset.selectionReveals ?? 0) + 1,
        );
      }
    });
  }, REVEAL);
}

test.describe("Library selection on desktop", () => {
  test.use({ platform: "windows" });

  test("reveals the toolbar once per entry, with steady controls and immediate keyboard cancellation", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "Desktop keyboard and title bar");
    await page.goto("/");
    await watchReveals(page);

    const toolbar = page.locator("[data-page-toolbar]").first();
    const root = page.locator("html");
    const normal = await boxOf(toolbar);
    const first = series(page).getByRole("link").first();
    await first.click({ modifiers: ["Control"] });

    await expect(series(page).getByRole("checkbox").first()).toBeChecked();
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await expect(root).toHaveAttribute("data-checked-on-reveal", "1");
    const cancel = page.getByRole("button", { name: "Cancel selecting" });
    const all = page.getByRole("button", { name: "Select all" });
    await expect(cancel).toHaveCount(1);
    await expect(all).toBeEnabled();
    expect(await boxOf(toolbar)).toEqual(normal);
    const buttons = [await boxOf(cancel), await boxOf(all)];
    await page.keyboard.press("Control+a");
    await expect(
      series(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(LIBRARY.length);
    expect([await boxOf(cancel), await boxOf(all)]).toEqual(buttons);
    await settle(toolbar);
    await expect(root).toHaveAttribute("data-selection-reveals", "1");

    await page.keyboard.press("Escape");
    await expect(cancel).toHaveCount(0);
    await first.click({ modifiers: ["Control"] });
    await expect(root).toHaveAttribute("data-selection-reveals", "2");
    await page.keyboard.press("Escape");
    await expect(cancel).toHaveCount(0);
    await expect(first).toBeVisible();
    expect(await boxOf(toolbar)).toEqual(normal);
  });
});

test(
  "reveals the native selection header after a long press with the first check already present",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(
      platform !== "android" && platform !== "ios",
      "Native phone toolbar",
    );
    await page.goto("/");
    await watchReveals(page);
    await selectByLongPress(page, series(page).getByRole("listitem").first());

    const root = page.locator("html");
    const cancel = page.getByRole("button", {
      name: platform === "ios" ? "Done" : "Cancel selecting",
    });
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await expect(root).toHaveAttribute("data-checked-on-reveal", "1");
    await expect(
      series(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
    const all = page.getByRole("button", { name: "Select all" });
    const boxes = [await boxOf(cancel), await boxOf(all)];
    await all.tap();
    await expect(
      series(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(LIBRARY.length);
    expect([await boxOf(cancel), await boxOf(all)]).toEqual(boxes);
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await cancel.tap();
    await expect(cancel).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  },
);

test.describe("Library selection with still motion", () => {
  test.use({ platform: "windows" });

  for (const preference of ["Navigation off", "reduced motion"] as const) {
    test(`keeps the controls still with ${preference}`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, "Desktop selection toolbar");
      if (preference === "Navigation off") {
        await page.goto("/settings/advanced");
        await page.getByRole("link", { name: "Animations" }).click();
        await page.getByRole("switch", { name: "Navigation" }).click();
      } else {
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
      await page.goto("/");
      await series(page)
        .getByRole("link")
        .first()
        .click({ modifiers: ["Control"] });

      await expect(page.locator("[data-page-toolbar]").first()).toHaveCSS(
        "animation-name",
        "none",
      );
      await expect(series(page).getByRole("checkbox").first()).toBeChecked();
      await expect(
        page.getByRole("button", { name: "Select all" }),
      ).toBeEnabled();
    });
  }
});

test.describe("Library selection in the macOS toolbar", () => {
  testOnlyInItsWebview("macos");
  test.use({ platform: "macos", viewport: { width: 1280, height: 800 } });

  test("keeps Finder-style checks and reveals the actions only once per session", async ({
    page,
  }) => {
    await page.goto("/");
    await watchReveals(page);
    const first = series(page).getByRole("checkbox").first();
    const root = page.locator("html");
    const group = page.getByRole("group", { name: "Selected series" });
    await series(page)
      .getByRole("link")
      .first()
      .click({ modifiers: ["Meta"] });
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await expect(first).toBeChecked();
    await expect(page.locator('[data-slot="selection-mark"]')).toHaveCount(0);
    await expect(group).toHaveCount(1);
    const markRead = group.getByRole("button", { name: "Mark as read" });
    const position = await boxOf(markRead);

    await first.click({ modifiers: ["Meta"] });
    await expect(first).not.toBeChecked();
    await expect(group).toHaveCount(0);
    await first.click({ modifiers: ["Meta"] });
    await expect(group).toHaveCount(1);
    expect(await boxOf(markRead)).toEqual(position);
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await page.keyboard.press("Escape");
    await expect(group).toHaveCount(0);
  });
});

test.describe("Library selection in the Linux action pill", () => {
  testOnlyInItsWebview("linux");
  test.use({ platform: "linux", viewport: { width: 1440, height: 900 } });

  test("holds the pill buttons steady when the count gains a digit", async ({
    page,
  }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.goto("/");
    await series(page)
      .getByRole("link")
      .first()
      .click({ modifiers: ["Control"] });
    const group = page.getByRole("group", { name: "Selected series" });
    const markRead = group.getByRole("button", { name: "Mark as read" });
    await expect(group.getByText("1 selected")).toBeVisible();
    const position = await boxOf(markRead);

    await page.keyboard.press("Control+a");
    await expect(group.getByText("12 selected")).toBeVisible();
    expect(await boxOf(markRead)).toEqual(position);
  });
});

test(
  "keeps expanded iPhone labels and the selection count in the top bar at large text size",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(platform !== "ios", "iPhone selection toolbar");
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.goto("/");
    const covers = page.getByRole("list", { name: pseudo.library_series_list });
    await selectByLongPress(page, covers.getByRole("listitem").first());
    const all = page.getByRole("button", { name: pseudo.library_select_all });
    const done = page.getByRole("button", {
      name: pseudo.library_selection_done,
    });
    const buttons = [await boxOf(all), await boxOf(done)];
    const toolbar = await boxOf(page.locator("[data-page-toolbar]").first());

    for (const button of buttons) {
      expect(button.x).toBeGreaterThanOrEqual(toolbar.x);
      expect(button.x + button.width).toBeLessThanOrEqual(
        toolbar.x + toolbar.width,
      );
    }
    await all.tap();
    await expect(
      page.getByText(
        pseudo.library_selected_series.replace(
          "{count}",
          String(LIBRARY.length),
        ),
      ),
    ).toBeVisible();
    expect([await boxOf(all), await boxOf(done)]).toEqual(buttons);
    await done.tap();
    await expect(done).toHaveCount(0);
  },
);
