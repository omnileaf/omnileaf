import type { Locator, Page } from "@playwright/test";

import english from "../../messages/en.json" with { type: "json" };
import pseudo from "../../messages/en-XA.json" with { type: "json" };

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesOrAMomentPassed,
  viewportOf,
  selectByLongPress,
  setTextScale,
  settle,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  testOnlyInItsWebview,
  test,
} from "./fixtures.ts";
import { commandsAsked } from "./fake-backend.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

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
    if (platform === "ios") {
      await expect(root).toHaveAttribute("data-selection-reveals", "2");
      await expect(root).toHaveAttribute("data-checked-on-reveal", "1");
    }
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
    if (platform === "ios") {
      await expect(root).toHaveAttribute("data-selection-reveals", "2");
    }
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

  test("waits for a drag from empty space to touch the first cover", async ({
    page,
  }) => {
    await page.goto("/");
    await watchReveals(page);
    const cards = series(page).getByRole("listitem");
    const first = await boxOf(cards.nth(0));
    const second = await boxOf(cards.nth(1));
    const gap = (first.x + first.width + second.x) / 2;
    const dragInset = 10;
    await page.mouse.move(gap, first.y + dragInset);
    await page.mouse.down();
    await page.mouse.move(gap, first.y + dragInset * 2);
    const root = page.locator("html");
    await expect(page.locator("[data-drag-box]")).toBeVisible();
    await expect(
      series(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(0);
    await framesOrAMomentPassed(page);
    await expect(root).not.toHaveAttribute("data-selection-reveals", /.+/);

    const dragY = first.y + dragInset * 2;
    const coverX = second.x + second.width / 2;
    const checked = series(page).getByRole("checkbox", { checked: true });
    const group = page.getByRole("group", { name: "Selected series" });
    await page.mouse.move(coverX, dragY);
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await expect(root).toHaveAttribute("data-checked-on-reveal", "1");
    await page.mouse.move(gap, dragY);
    await expect(checked).toHaveCount(0);
    await expect(group).toHaveCount(0);
    await page.mouse.move(coverX, dragY);
    await expect(checked).toHaveCount(1);
    await settle(group);
    await expect(root).toHaveAttribute("data-selection-reveals", "1");
    await page.mouse.up();
  });

  test("does not play an old reveal after motion is re-enabled", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await watchReveals(page);
    await series(page)
      .getByRole("link")
      .first()
      .click({ modifiers: ["Meta"] });
    const group = page.getByRole("group", { name: "Selected series" });
    await expect(group).toBeVisible();

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await settle(group);
    await expect(page.locator("html")).not.toHaveAttribute(
      "data-selection-reveals",
      /.+/,
    );
  });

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

  let deferredTotal = Promise.withResolvers<number>();
  const PAGED_LIBRARY = sampleSeries(150);
  const readPage = pagedSeries(() => PAGED_LIBRARY);
  let readLaterPage = false;

  test.describe("with a count that arrives after the first page", () => {
    test.use({
      backend: {
        ...DEFAULT_BACKEND,
        librarySeries: (after, listing) => {
          readLaterPage ||= after !== null;
          return readPage(after, listing);
        },
        librarySeriesCount: () => deferredTotal.promise,
      },
    });

    test("keeps the action pill steady through paging and a delayed total", async ({
      page,
    }) => {
      deferredTotal = Promise.withResolvers<number>();
      readLaterPage = false;
      await page.goto("/");
      await watchReveals(page);
      await series(page)
        .getByRole("link")
        .first()
        .click({ modifiers: ["Control"] });
      const group = page.getByRole("group", { name: "Selected series" });
      const button = group.getByRole("button", { name: "Mark as read" });
      const position = await boxOf(button);

      await expect(async () => {
        await page.getByRole("main").evaluate((main) => {
          main.scrollTo({ top: main.scrollHeight });
        });
        expect(readLaterPage).toBe(true);
      }).toPass();
      expect((await boxOf(button)).x).toBe(position.x);

      deferredTotal.resolve(PAGED_LIBRARY.length);
      await expect
        .poll(async () => (await commandsAsked(page)).unanswered)
        .toBe(0);
      await framesOrAMomentPassed(page);
      await settle(group);
      expect((await boxOf(button)).x).toBe(position.x);
      await expect(page.locator("html")).toHaveAttribute(
        "data-selection-reveals",
        "1",
      );
    });
  });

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

async function fitBeforeWrapping(
  count: Locator,
  expandedText: string,
): Promise<void> {
  const page = count.page();
  const viewport = viewportOf(page);
  const width = await count.evaluate(
    async (label, { nextText, viewportWidth, tabletWidth }) => {
      await document.fonts.ready;
      const measure = document.createElement("span");
      measure.className = label.getAttribute("class") ?? "";
      measure.style.position = "absolute";
      measure.style.visibility = "hidden";
      measure.style.whiteSpace = "nowrap";
      measure.style.inlineSize = "max-content";
      label.after(measure);

      measure.textContent = label.textContent;
      const shortWidth = measure.getBoundingClientRect().width;
      measure.textContent = nextText;
      const longWidth = measure.getBoundingClientRect().width;
      measure.remove();

      const between = (shortWidth + longWidth) / 2;
      const widthForCount = (): number =>
        Math.floor(
          viewportWidth + between - label.getBoundingClientRect().width,
        );
      const toolbar = label.parentElement;
      if (widthForCount() >= tabletWidth && toolbar !== null) {
        toolbar.style.paddingInline = "0";
        toolbar.style.columnGap = "0";
      }
      return widthForCount();
    },
    {
      nextText: expandedText,
      viewportWidth: viewport.width,
      tabletWidth: MEDIUM_MIN_WIDTH,
    },
  );
  expect(width).toBeLessThan(MEDIUM_MIN_WIDTH);
  await page.setViewportSize({ ...viewport, width });
  await framesOrAMomentPassed(page);
}

for (const [locale, messages] of [
  ["en", english],
  ["en-XA", pseudo],
] as const) {
  test(
    `keeps iPhone actions steady and the count legible at large text size in ${locale}`,
    { tag: "@native" },
    async ({ page, platform }) => {
      test.skip(platform !== "ios", "iPhone selection toolbar");
      await page.setViewportSize({ width: 360, height: 844 });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.addInitScript((language) => {
        window.localStorage.setItem("omnileaf.language", language);
      }, locale);
      await page.goto("/");
      const covers = page.getByRole("list", {
        name: messages.library_series_list,
      });
      await selectByLongPress(page, covers.getByRole("listitem").first());
      const all = page.getByRole("button", {
        name: messages.library_select_all,
      });
      const done = page.getByRole("button", {
        name: messages.library_selection_done,
      });
      const countText = (count: number): string =>
        messages.library_selected_series.replace("{count}", String(count));
      const initialCount = page.getByText(countText(1));
      const expandedText = countText(LIBRARY.length);
      await fitBeforeWrapping(initialCount, expandedText);
      const firstCount = await boxOf(initialCount);
      const buttons = [await boxOf(all), await boxOf(done)];
      const toolbar = await boxOf(page.locator("[data-page-toolbar]").first());

      for (const button of buttons) {
        expect(button.x).toBeGreaterThanOrEqual(toolbar.x);
        expect(button.x + button.width).toBeLessThanOrEqual(
          toolbar.x + toolbar.width,
        );
      }
      await all.tap();
      const count = page.getByText(expandedText);
      await expect(count).toBeVisible();
      expect(
        await count.evaluate((label) => label.scrollWidth <= label.clientWidth),
      ).toBe(true);
      expect((await boxOf(count)).height).toBeGreaterThan(firstCount.height);
      expect([await boxOf(all), await boxOf(done)]).toEqual(buttons);
      await expect(all).toBeInViewport({ ratio: 1 });
      await expect(done).toBeInViewport({ ratio: 1 });
      await done.tap();
      await expect(done).toHaveCount(0);
    },
  );
}
