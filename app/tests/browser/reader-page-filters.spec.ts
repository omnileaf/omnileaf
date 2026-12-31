import type { Locator, Page } from "@playwright/test";

import { ANIMATIONS_PREFERENCE_KEY } from "../../src/lib/appearance/animations-preference.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  settle,
  test,
} from "./fixtures.ts";
import { INSTANT_TURNS } from "./instant-turns.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  openLongStrip,
  pressControl,
  readerBackend,
  servePages,
  tallStripBook,
} from "./reader-book.ts";
import { ReaderChoice } from "./reading-settings-tabs.ts";

const SHARED = "omnileaf.readerSettings.all";
const SERIES = `omnileaf.readerSettings.series.${BOOK_SERIES_ID}`;
const BESIDE_THE_MENU = 8;
const READER_FILTER = "Page filter";
const PAGE_FILTERS_DRAWN = {
  paper: "grayscale(0) sepia(0.24) saturate(0.85) brightness(0.96) contrast(1)",
  sepia: "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
  greyscale: "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
  highContrast:
    "grayscale(0) sepia(0) saturate(1) brightness(1) contrast(1.38)",
} as const;

function setting(page: Page): Locator {
  return page.getByRole("combobox", { name: READER_FILTER });
}

async function openSettings(page: Page): Promise<void> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await expect(setting(page)).toBeVisible();
  await settle(
    page
      .getByRole("dialog", { name: "Reading settings" })
      .or(page.getByRole("complementary", { name: "Reading settings" })),
  );
}

async function openShortDrawer(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 520 });
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
  });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await openSettings(page);
}

/** Waits for the frames the menu fades out over before it asks whether the menu has gone, as a WebKit just started can draw none for seconds. */
async function choose(page: Page, name: string): Promise<void> {
  await setting(page).click();
  await page.getByRole("option", { name, exact: true }).click();
  await framesPassed(page);
  await expect(filterMenu(page)).toHaveCount(0);
}

function filterMenu(page: Page): Locator {
  return page.getByRole("listbox", {
    name: READER_FILTER,
    includeHidden: true,
  });
}

async function putTriggerAtDrawerEdge(trigger: Locator): Promise<void> {
  await trigger.evaluate((element) => {
    const scroller = element.closest(".overflow-y-auto");
    if (scroller === null) {
      throw new Error("No settings scroller");
    }
    scroller.scrollTop +=
      element.getBoundingClientRect().bottom -
      scroller.getBoundingClientRect().bottom +
      2;
  });
  await expect(trigger).toBeInViewport({ ratio: 1 });
}

async function expectActionExposed(button: Locator): Promise<void> {
  await expect
    .poll(() =>
      button.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const x = (left + right) / 2;
        const y = (top + bottom) / 2;
        const inset = 1;
        const points = [
          [x, y],
          [left + inset, y],
          [right - inset, y],
          [x, top + inset],
          [x, bottom - inset],
        ] as const;
        return points.every(([inline, block]) =>
          element.contains(document.elementFromPoint(inline, block)),
        );
      }),
    )
    .toBe(true);
}

async function clickPreviewAction(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name, exact: true });
  await expectActionExposed(button);
  await button.click();
}

async function savedLook(page: Page): Promise<Record<string, string | null>> {
  return page.evaluate(
    (keys) =>
      Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
    [SHARED, SERIES, `omnileaf.readerSettings.scope.${BOOK_SERIES_ID}`],
  );
}

/** The platforms whose web view is WebKit, which draws a filter without the graphics card unless its picture has a layer. */
const WEBKIT_PLATFORMS = ["ios", "linux", "macos"];

function pagesWithFilterLayer(page: Page): Promise<string[]> {
  return page
    .locator('img[alt^="Page "]')
    .evaluateAll((images) =>
      images
        .filter((image) => getComputedStyle(image).willChange === "filter")
        .map((image) => image.getAttribute("alt") ?? ""),
    );
}

async function drawsFiltersInLayers(page: Page): Promise<boolean> {
  const platform = await page.evaluate(
    () => document.documentElement.dataset.platform ?? "",
  );
  return WEBKIT_PLATFORMS.includes(platform);
}

test.describe("page filters", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });

  test("draws a filtered page in a layer of its own where the web view is WebKit", async ({
    page,
  }) => {
    await openShortDrawer(page);
    expect(await pagesWithFilterLayer(page)).toEqual([]);

    await choose(page, "Sepia");

    const layered = await pagesWithFilterLayer(page);
    expect(layered.includes("Page 1")).toBe(await drawsFiltersInLayers(page));
    await page.getByRole("button", { name: "Cancel filter preview" }).click();
    await expect.poll(() => pagesWithFilterLayer(page)).toEqual([]);
  });

  for (const { device, viewport } of [
    { device: "an Android phone", viewport: undefined },
    {
      device: "an Android phone on its side",
      viewport: { width: 844, height: 390 },
    },
    { device: "an Android tablet", viewport: { width: 820, height: 1180 } },
  ]) {
    for (const [motion, isStill] of [
      ["over the effects time", false],
      ["at once under reduced motion", true],
      ["at once with Reader controls off", true],
    ] as const) {
      test(`takes a filter on ${motion} on ${device}`, async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "android", "Android's motion");
        if (viewport !== undefined) {
          await page.setViewportSize(viewport);
        }
        if (motion === "at once under reduced motion") {
          await page.emulateMedia({ reducedMotion: "reduce" });
        } else if (isStill) {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "reader");
          }, ANIMATIONS_PREFERENCE_KEY);
        }
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
        });
        await servePages(page);
        await page.goto(`/read/${BOOK_ID}`);
        const artwork = page.locator('img[alt="Page 1"][data-decoded]');
        await expect(artwork).toBeVisible();
        await openSettings(page);
        const started = artwork.evaluate(
          (image, plays) =>
            new Promise<{ ms: number; easing: string } | null>((resolve) => {
              image.addEventListener("transitionrun", (event) => {
                const running = image
                  .getAnimations()
                  .find(
                    (motion) =>
                      motion instanceof CSSTransition &&
                      motion.transitionProperty === "filter",
                  );
                if (
                  event instanceof TransitionEvent &&
                  event.propertyName === "filter"
                ) {
                  const timing = running?.effect?.getTiming();
                  resolve({
                    ms: Number(timing?.duration),
                    easing: String(timing?.easing),
                  });
                }
              });
              if (!plays) {
                const watched = new MutationObserver(() => {
                  requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                      resolve(null);
                    });
                  });
                });
                watched.observe(image, { attributeFilter: ["style"] });
              }
            }),
          !isStill,
        );

        await choose(page, "Sepia");

        expect(await started).toEqual(
          isStill
            ? null
            : { ms: 233, easing: expect.stringMatching(/^linear\(/) },
        );
        await expect(artwork).toHaveCSS(
          "filter",
          "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
        );
      });
    }
  }

  /** Counts only eases that ran, as Chromium also reports an end after no time at all when its compositor starts one a hair later than the page expects. */
  test("eases from one filter into another on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android phones' motion");
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const artwork = page.locator('img[alt="Page 1"][data-decoded]');
    await expect(artwork).toBeVisible();
    await openSettings(page);
    await artwork.evaluate((image) => {
      const eased: string[] = [];
      Object.assign(window, { filtersEased: eased });
      image.addEventListener("transitionend", (event) => {
        if (
          event instanceof TransitionEvent &&
          event.propertyName === "filter" &&
          event.elapsedTime > 0
        ) {
          eased.push(getComputedStyle(image).filter);
        }
      });
    });

    const filters = [
      ["Sepia", PAGE_FILTERS_DRAWN.sepia],
      ["Greyscale", PAGE_FILTERS_DRAWN.greyscale],
      ["High contrast", PAGE_FILTERS_DRAWN.highContrast],
      ["Paper", PAGE_FILTERS_DRAWN.paper],
    ] as const;
    for (const [index, [name]] of filters.entries()) {
      await choose(page, name);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { filtersEased: string[] }).filtersEased,
          ),
        )
        .toEqual(filters.slice(0, index + 1).map(([, drawn]) => drawn));
    }
  });

  test("previews artwork, cancels without saving, and remembers an applied filter", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const artwork = page.locator('img[alt="Page 1"][data-decoded]');
    await expect(artwork).toBeVisible();
    await openSettings(page);
    const initial = await savedLook(page);
    const source = await artwork.getAttribute("src");

    await choose(page, "Paper");
    await expect(artwork).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.24) saturate(0.85) brightness(0.96) contrast(1)",
    );
    await expect(setting(page)).toHaveCSS("filter", "none");
    expect(await savedLook(page)).toEqual(initial);

    await clickPreviewAction(page, "Cancel filter preview");
    await expect(artwork).toHaveCSS("filter", "none");
    await expect(setting(page)).toHaveText("Original");
    await expect(setting(page)).toBeFocused();
    expect(await savedLook(page)).toEqual(initial);

    await new ReaderChoice(page.locator("[data-reader-settings]"), {
      field: "Apply to",
    }).choose("This series");
    const beforeApply = await savedLook(page);
    await choose(page, "Greyscale");
    await clickPreviewAction(page, "Apply filter");
    const applied = await savedLook(page);
    expect(applied[SERIES]).toContain('"pageFilter":"greyscale"');
    expect(applied[SHARED]).toEqual(beforeApply[SHARED]);
    await choose(page, "High contrast");
    await expect(artwork).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0) saturate(1) brightness(1) contrast(1.38)",
    );
    await clickPreviewAction(page, "Cancel filter preview");
    await expect(artwork).toHaveCSS(
      "filter",
      "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
    );
    await expect(artwork).toHaveAttribute("src", source ?? "");
    await expect(page.locator("[data-shown-page]")).toHaveAttribute(
      "data-shown-page",
      "1",
    );

    await page.reload();
    await expect(artwork).toHaveCSS(
      "filter",
      "grayscale(1) sepia(0) saturate(1) brightness(1) contrast(1)",
    );
  });

  test("reveals both preview actions when opening the menu at the drawer edge", async ({
    page,
  }) => {
    await openShortDrawer(page);
    const trigger = setting(page);
    await trigger.scrollIntoViewIfNeeded();

    const cancel = page.getByRole("button", { name: "Cancel filter preview" });
    const apply = page.getByRole("button", { name: "Apply filter" });
    for (const [filter, action] of [
      ["Paper", cancel],
      ["Greyscale", apply],
    ] as const) {
      await putTriggerAtDrawerEdge(trigger);
      await choose(page, filter);
      await expectActionExposed(cancel);
      await expectActionExposed(apply);

      await action.click();

      await expect(trigger).toBeFocused();
      await expect(cancel).toBeHidden();
    }
    await expect(trigger).toHaveText("Greyscale");
  });

  test("reveals the new preview after closed-trigger typeahead", async ({
    page,
  }) => {
    await openShortDrawer(page);
    const trigger = setting(page);
    await trigger.focus();
    await putTriggerAtDrawerEdge(trigger);

    await page.keyboard.press("p");

    await expect(filterMenu(page)).toHaveCount(0);
    await expect(trigger).toHaveText("Paper");
    await expect(trigger).toBeFocused();
    await expectActionExposed(
      page.getByRole("button", { name: "Cancel filter preview" }),
    );
    await clickPreviewAction(page, "Apply filter");
    await expect(trigger).toHaveText("Paper");
    const saved = await savedLook(page);
    expect([saved[SHARED], saved[SERIES]].join(" ")).toContain(
      '"pageFilter":"paper"',
    );
  });

  for (const dismissal of ["Escape", "Shift+Tab", "outside click"] as const) {
    test(`keeps a clipped preview in place when dismissing its menu with ${dismissal}`, async ({
      page,
    }) => {
      await openShortDrawer(page);
      await choose(page, "Paper");
      const trigger = setting(page);
      await trigger.focus();
      await putTriggerAtDrawerEdge(trigger);
      const cancel = page.getByRole("button", {
        name: "Cancel filter preview",
      });
      await expect(cancel).not.toBeInViewport();
      await page.keyboard.press("Enter");
      await expect(filterMenu(page)).toBeVisible();

      if (dismissal === "outside click") {
        const heading = await boxOf(
          page.getByRole("heading", { name: "Reading settings" }),
        );
        await page.mouse.click(
          heading.x - BESIDE_THE_MENU,
          heading.y + heading.height / 2,
        );
      } else {
        await page.keyboard.press(dismissal);
      }

      await expect(filterMenu(page)).toHaveCount(0);
      await expect(trigger).toHaveText("Paper");
      await expect(cancel).not.toBeInViewport();
      if (dismissal === "Shift+Tab") {
        await expect(trigger).not.toBeFocused();
        await expect(page.locator(":focus")).toBeInViewport();
      }
      await cancel.click();
      await expect(trigger).toHaveText("Original");
    });
  }

  for (const turns of [{ pageTurn: "slide" }, INSTANT_TURNS] as const) {
    test(`filters both pages of a spread and keeps its position with ${turns.pageTurn}`, async ({
      page,
    }) => {
      await page.addInitScript(
        ({ key, look }) => {
          localStorage.setItem(key, look);
          localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
        },
        { key: SHARED, look: JSON.stringify({ layout: "two", ...turns }) },
      );
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await expect(
        page.getByRole("img", { name: "Page 1", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("ArrowRight");
      const left = page.getByRole("img", { name: "Page 2", exact: true });
      const right = page.getByRole("img", { name: "Page 3", exact: true });
      await expect(left).toBeVisible();
      await expect(right).toBeVisible();
      await page.keyboard.press("m");
      await openSettings(page);

      await setting(page).press("Enter");
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");

      await expect(left).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0) saturate(1) brightness(1) contrast(1.38)",
      );
      await expect(right).toHaveCSS(
        "filter",
        "grayscale(0) sepia(0) saturate(1) brightness(1) contrast(1.38)",
      );
      await page.keyboard.press("Escape");
      await expect(setting(page)).toBeHidden();
      await expect(left).toHaveCSS("filter", "none");
      await expect(right).toHaveCSS("filter", "none");
      await expect(page.locator("[data-shown-page]")).toHaveAttribute(
        "data-shown-page",
        "2",
      );
    });
  }

  test("Escape discards a preview and closes settings while a button's tooltip shows", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "pointer screens only");
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const artwork = page.locator('img[alt="Page 1"][data-decoded]');
    await expect(artwork).toBeVisible();
    await openSettings(page);
    await choose(page, "Paper");
    await page.getByRole("button", { name: "Bookmark this page" }).hover();
    await expect(page.locator("[data-tooltip-content]")).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(setting(page)).toBeHidden();
    await expect(artwork).toHaveCSS("filter", "none");
    await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
  });

  test("leaves private stand-in pages unfiltered", async ({ page }) => {
    await page.addInitScript((key) => {
      localStorage.setItem(key, JSON.stringify({ pageFilter: "highContrast" }));
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({
          activity: { kind: "on" },
          options: {
            blankReaderPages: true,
            showLabel: true,
            turnOffAfterAnHour: false,
          },
        }),
      );
    }, SHARED);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);

    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toHaveCSS("filter", "none");
    await expect(page.locator("[data-shown-page] img")).toHaveCount(0);
  });
});

test.describe("phone drawer filter focus", { tag: "@native" }, () => {
  test.use({ backend: readerBackend(DEFAULT_BACKEND) });
  test.skip(({ platform }) => platform !== "ios" && platform !== "android");

  for (const action of ["Cancel filter preview", "Apply filter"] as const) {
    test(`reveals the clipped trigger after ${action}`, async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await openSettings(page);
      await choose(page, "Sepia");
      const trigger = setting(page);
      const button = page.getByRole("button", { name: action });
      await button.scrollIntoViewIfNeeded();
      await trigger.evaluate((element) => {
        const scroller = element.closest(".overflow-y-auto");
        if (scroller === null) {
          throw new Error("No settings scroller");
        }
        scroller.scrollTop +=
          element.getBoundingClientRect().bottom -
          scroller.getBoundingClientRect().top +
          1;
      });
      await expect(trigger).not.toBeInViewport();
      await expect(button).toBeInViewport({ ratio: 1 });

      await button.click();

      await expect(trigger).toBeFocused();
      await expect(trigger).toBeInViewport({ ratio: 1 });
    });
  }
});

test.describe("long-strip page filters", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      openBook: () => ({
        ...tallStripBook(),
        reading: { state: "started", page: 14 },
        startPage: 13,
      }),
    },
  });

  test("gives only the filtered pages near the screen a layer, wherever the strip is", async ({
    page,
  }) => {
    await openLongStrip(page);
    const strip = page.locator("[data-strip]");
    await expect(strip.locator('img[alt="Page 14"]')).toBeInViewport();
    await openSettings(page);
    expect(await pagesWithFilterLayer(page)).toEqual([]);

    await choose(page, "Sepia");

    const isLayered = await drawsFiltersInLayers(page);
    const near = await pagesWithFilterLayer(page);
    expect(near.includes("Page 14")).toBe(isLayered);
    expect(near).not.toContain("Page 1");
    await strip.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect
      .poll(async () => (await pagesWithFilterLayer(page)).includes("Page 1"))
      .toBe(isLayered);
    expect(await pagesWithFilterLayer(page)).not.toContain("Page 14");
  });

  test("filters mid-strip artwork through inheritance and preserves the offset", async ({
    page,
  }) => {
    await openLongStrip(page);
    const strip = page.locator("[data-strip]");
    const artwork = strip.locator('img[alt="Page 14"]');
    await expect(artwork).toBeInViewport();
    await openSettings(page);

    const before = await strip.evaluate((element) => element.scrollTop);
    expect(before).toBeGreaterThan(0);

    await choose(page, "Sepia");

    await expect(artwork).toHaveCSS(
      "filter",
      "grayscale(0) sepia(0.94) saturate(1) brightness(1) contrast(1)",
    );
    await expect(strip).toHaveCSS("filter", "none");
    await expect(strip.locator('img[style*="filter"]')).toHaveCount(0);
    expect(await strip.evaluate((element) => element.scrollTop)).toBe(before);

    await page.getByRole("button", { name: "Cancel filter preview" }).click();
    await expect(artwork).toHaveCSS("filter", "none");
    expect(await strip.evaluate((element) => element.scrollTop)).toBe(before);
  });
});
