import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import { commandsAsked, emitFakeEvent } from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { sampleSeries, SERIES_PER_PAGE } from "./series-catalog.ts";
import { restingTop } from "./steady-scroll.ts";

const FIRST_PAGE = sampleSeries(SERIES_PER_PAGE);
const NEXT_PAGE = sampleSeries(1, SERIES_PER_PAGE + 1);
const OLD = sampleSeries(1, 80);
let earlier: PromiseWithResolvers<undefined>;
let latest: PromiseWithResolvers<undefined>;
let asked: string[];
let pages: number;
let libraryReranked: boolean;

test.use({
  platform: async ({ isMobile, browserName }, use) => {
    await use(
      isMobile ? (browserName === "webkit" ? "ios" : "android") : "linux",
    );
  },
  backend: {
    ...DEFAULT_BACKEND,
    librarySearch: async (after, search) => {
      asked.push(search.text);
      if (search.text === "earlier") {
        await earlier.promise;
        return { series: foundByTitle(OLD), next: null };
      }
      if (search.text === "latest") {
        await latest.promise;
      }
      if (after !== null) {
        pages += 1;
        return {
          series: foundByTitle(
            search.text === "partial" ? FIRST_PAGE.slice(0, 1) : NEXT_PAGE,
          ),
          next: null,
        };
      }
      if (search.text === "partial") {
        return { series: foundByTitle(FIRST_PAGE.slice(1)), next: "next" };
      }
      if (search.text === "reranked" || libraryReranked) {
        return { series: foundByTitle(FIRST_PAGE.toReversed()), next: null };
      }
      return search.text === "paged"
        ? { series: foundByTitle(FIRST_PAGE), next: "next" }
        : {
            series: foundByTitle(
              search.text === "latest"
                ? FIRST_PAGE.slice(0, 2).reverse()
                : FIRST_PAGE.slice(0, 2),
            ),
            next: null,
          };
    },
  },
});

test.beforeEach(async ({ page }) => {
  earlier = Promise.withResolvers();
  latest = Promise.withResolvers();
  asked = [];
  pages = 0;
  libraryReranked = false;
  await page.addInitScript(() => {
    const animate = Object.getOwnPropertyDescriptors(Element.prototype).animate
      .value;
    if (animate === undefined) {
      throw new Error("Web Animations are unavailable");
    }
    Element.prototype.animate = function (keyframes, options) {
      const animation = animate.call(this, keyframes, options);
      if (
        this instanceof HTMLElement &&
        this.matches("[data-search-results-pane]")
      ) {
        const root = document.documentElement;
        root.dataset.searchReveals = String(
          Number(root.dataset.searchReveals ?? "0") + 1,
        );
        if (root.dataset.holdSearchReveal === "true") {
          animation.pause();
        }
      }
      return animation;
    };
  });
});

function reveals(page: Page): Promise<string | undefined> {
  return page.locator("html").evaluate((root) => root.dataset.searchReveals);
}

/** The result the keys picked, an option on a desktop and a link on an iPhone. */
function resultNamed(page: Page, name: RegExp): Locator {
  return page
    .getByRole("option", { name })
    .or(page.getByRole("link", { name }));
}

function resultAt(page: Page, place: number): Locator {
  return page.locator(
    `[data-search-results-pane] [aria-posinset="${String(place)}"]`,
  );
}

async function expectPicked(
  page: Page,
  chosen: Locator,
  platform: Platform | undefined,
): Promise<void> {
  if (platform === "ios") {
    await expect(chosen).toHaveAttribute("data-picked");
    return;
  }
  await expect(chosen).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Search your library")).toHaveAttribute(
    "aria-activedescendant",
    (await chosen.getAttribute("id")) ?? "",
  );
}

async function expectNothingPicked(page: Page): Promise<void> {
  await expect(page.locator("[data-picked]")).toHaveCount(0);
  await expect(page.getByLabel("Search your library")).not.toHaveAttribute(
    "aria-activedescendant",
  );
}

async function openSearch(page: Page) {
  await page.goto("/search");
  return page.getByLabel("Search your library");
}

test("reveals only the latest reply and keeps the typed query and focus", async ({
  page,
}) => {
  const field = await openSearch(page);
  await field.fill("initial");
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();

  await field.fill("earlier");
  await expect.poll(() => asked).toContain("earlier");
  await field.fill("latest");
  await expect.poll(() => asked).toContain("latest");
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();
  latest.resolve(undefined);
  await expect(
    page.locator("[data-search-results-pane] [aria-posinset='1']"),
  ).toContainText("Sample Series 0002");
  earlier.resolve(undefined);
  await expect.poll(async () => (await commandsAsked(page)).unanswered).toBe(0);

  await expect.poll(() => reveals(page)).toBe("1");
  await expect(
    page.getByText("Sample Series 0080", { exact: true }),
  ).toHaveCount(0);
  await expect(field).toHaveValue("latest");
  await expect(field).toBeFocused();
});

test("retains the arrow-selected series when a changed query reorders it", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0001/);
  await field.fill("initial");
  await expect(chosen).toBeVisible();
  await field.press("ArrowDown");
  await expectPicked(page, chosen, platform);

  await field.fill("reranked");

  await expect(resultAt(page, 50)).toContainText("Sample Series 0001");
  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(
    /\/series\/0190a3e4-0000-8000-8000-000000000001$/,
  );
});

test("keeps selection dormant while the first page lacks the series", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0001/);
  await field.fill("initial");
  await expect(chosen).toBeVisible();
  await field.press("ArrowDown");

  await field.fill("partial");
  await expect(resultAt(page, 1)).toContainText(/Sample Series 0002/);
  await field.press("Enter");

  await expect(page).toHaveURL("/search");
  await expectNothingPicked(page);
  expect(pages).toBe(0);

  await field.fill("reranked");
  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
});

async function resultsLaidOut(page: Page): Promise<void> {
  const grid = page.locator(
    '[data-search-results-pane] .virtual-rows[style*="--rows-size:"]',
  );
  await expect(grid).toBeAttached();
}

test("leaves the list at the chosen series after it has come to rest", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0001/);
  await field.fill("initial");
  await expect(chosen).toBeVisible();
  await resultsLaidOut(page);
  await field.press("ArrowDown");
  await field.fill("partial");
  await expect(chosen).toHaveCount(0);
  await restingTop(page);

  await field.fill("reranked");
  await expect(resultAt(page, 50)).toContainText("Sample Series 0001");
  expect(await restingTop(page)).toBeGreaterThan(0);

  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
});

async function scrollResults(page: Page, edge: "start" | "end"): Promise<void> {
  await resultsLaidOut(page);
  await page.getByRole("main").evaluate((main, to) => {
    main.scrollTop = to === "start" ? 0 : main.scrollHeight;
  }, edge);
}

test("restores the active option when paging brings back the selected series", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0001/);
  await field.fill("initial");
  await expect(chosen).toBeVisible();
  await field.press("ArrowDown");
  await expectPicked(page, chosen, platform);

  await field.fill("partial");
  await expect(chosen).toHaveCount(0);
  await expectNothingPicked(page);
  expect(pages).toBe(0);
  await scrollResults(page, "end");
  await expect(page.locator('[aria-setsize="50"]').first()).toBeAttached();
  await scrollResults(page, "end");

  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(
    /\/series\/0190a3e4-0000-8000-8000-000000000001$/,
  );
});

test("reconciles the active option after a library refresh reorders the same search", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0001/);
  await field.fill("initial");
  await expect(chosen).toBeVisible();
  await field.press("ArrowDown");
  await expectPicked(page, chosen, platform);

  libraryReranked = true;
  await emitFakeEvent(page, "library-changed");
  await expect(resultAt(page, 1)).toContainText(/Sample Series 0050/);

  await expect(chosen).toHaveCount(0);
  await expectNothingPicked(page);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/search");
  await expect(field).toBeFocused();
  await scrollResults(page, "end");
  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
  expect(await reveals(page)).toBe("1");
});

test("only names the active option while manual scrolling leaves it drawn", async ({
  page,
  platform,
}) => {
  test.skip(
    platform === "android",
    "an Android phone's search has no arrow keys",
  );
  const field = await openSearch(page);
  const chosen = resultNamed(page, /Sample Series 0050/);
  await field.fill("reranked");
  await expect(chosen).toBeVisible();
  await field.press("ArrowDown");
  await expectPicked(page, chosen, platform);

  await scrollResults(page, "end");

  await expect(chosen).toHaveCount(0);
  await expectNothingPicked(page);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/search");
  await expect(field).toBeFocused();
  await scrollResults(page, "start");
  await expect(chosen).toBeInViewport();
  await expectPicked(page, chosen, platform);
});

test("scrolls and loads the next page without another reveal", async ({
  page,
}) => {
  const field = await openSearch(page);
  await field.fill("paged");
  await expect.poll(() => reveals(page)).toBe("1");
  await scrollResults(page, "end");

  await expect.poll(() => pages).toBe(1);
  await expect(page.locator('[aria-setsize="51"]').first()).toBeAttached();
  await scrollResults(page, "end");
  await expect(
    page.getByText("Sample Series 0051", { exact: true }),
  ).toBeVisible();
  await expect(reveals(page)).resolves.toBe("1");
});

for (const mode of [
  "reduced motion",
  "loading animations off",
  "Screenshot mode",
] as const) {
  test(`answers without a reveal with ${mode}`, async ({ page }) => {
    if (mode === "reduced motion") {
      await page.emulateMedia({ reducedMotion: "reduce" });
    } else if (mode === "loading animations off") {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.animationsStill", "loading");
      });
    } else {
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.screenshotMode",
          JSON.stringify({ activity: { kind: "on" } }),
        );
      });
    }
    const field = await openSearch(page);

    await field.fill("initial");

    await expect(
      page.getByRole("heading", { level: 2, name: "Series and books" }),
    ).toBeVisible();
    expect(await reveals(page)).toBeUndefined();
  });
}

test("stops an in-flight reveal when Screenshot mode starts and never replays it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "uses the desktop Screenshot mode shortcut");
  const field = await openSearch(page);
  const pane = page.locator("[data-search-results-pane]");
  await page.locator("html").evaluate((root) => {
    root.dataset.holdSearchReveal = "true";
  });
  await field.fill("initial");
  await expect
    .poll(() => pane.evaluate((element) => element.getAnimations().length))
    .toBe(1);

  await page.keyboard.press("Control+Shift+H");

  await expect(page.getByText("Screenshot mode is on")).toBeAttached();
  await expect
    .poll(() => pane.evaluate((element) => element.getAnimations().length))
    .toBe(0);
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toHaveCount(0);

  await page.keyboard.press("Control+Shift+H");
  await expect(page.getByText("Screenshot mode is off")).toBeAttached();
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();
  expect(await reveals(page)).toBe("1");
});

test("does not replay an answer when loading animations are turned back on", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.animationsStill", "loading");
  });
  const field = await openSearch(page);
  await field.fill("initial");
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();

  await page.evaluate(() => {
    const key = "omnileaf.animationsStill";
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  await expect(page.locator("html")).not.toHaveAttribute(
    "data-still",
    /loading/,
  );
  expect(await reveals(page)).toBeUndefined();
});

test("shows results when the pane has no Web Animations API", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  const field = await openSearch(page);
  await page.evaluate(() => {
    const animate = Object.getOwnPropertyDescriptors(Element.prototype).animate
      .value;
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      get(this: Element) {
        return this.matches("[data-search-results-pane]") ? undefined : animate;
      },
    });
  });

  await field.fill("initial");

  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-search-results-pane]")).toHaveCSS(
    "opacity",
    "1",
  );
  expect(await reveals(page)).toBeUndefined();
  expect(errors).toEqual([]);
});

test("does not replay an answer when reduced motion is turned off", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const field = await openSearch(page);
  await field.fill("initial");
  await expect(
    page.getByText("Sample Series 0001", { exact: true }),
  ).toBeVisible();

  await page.emulateMedia({ reducedMotion: "no-preference" });

  await expect(page.locator("[data-search-results-pane]")).toHaveCSS(
    "opacity",
    "1",
  );
  expect(await reveals(page)).toBeUndefined();
});
