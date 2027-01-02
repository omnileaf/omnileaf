import type { JSHandle, Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  targetOf,
  test,
  tokenColour,
  viewportOf,
  setAndroidFontSize,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  BOOK_SERIES_TITLE,
  BOOK_TITLE,
  NOT_STARTED,
  PAGE_COUNT,
  pressControl,
  readerBackend,
  readerBook,
  servePages,
  READER_MORE,
} from "./reader-book.ts";
import { stopTheClock } from "./stopped-clock.ts";
import { isCut } from "./text-lines.ts";

const TABLET = { width: 820, height: 1180 };
const IOS_BAR_EDGE_PX = 16;
const IOS_BAR_BUTTON_PX = 44;
const ANDROID_TARGET_PX = 48;
const ANDROID_BUTTON_PX = 40;
const ANDROID_ICON_PX = 24;
const BOOK_LINE_GAP_PX = 2;
const NAME_FLOOR_PX = 24;
const LARGE_IPHONE = { width: 440, height: 956 };
const IOS_NAME_FLOOR_PX = 40;
const LARGEST_APP_TEXT_SCALE = 1.3;
const ANDROID_ROW_PX = 56;
const ANDROID_SHEET_TITLE = { size: "22px", leading: "28px", weight: "400" };
const READER_THEME = "dark";
const BACK_TO_LIBRARY = "Back to the library";
const MORE_ACTIONS = [
  "Jump to page",
  "Mark read",
  "Start over",
  "Guided panels",
  "Split spread",
];
const NO_BLUR = "none";
const CLEAR = "rgba(0, 0, 0, 0)";
const LONG_BOOK_PAGES = 120;
const LAST_PAIR_END = LONG_BOOK_PAGES - 1;
const BACK_TO_SERIES = `Back to ${BOOK_SERIES_TITLE}`;
const FIRST_PAGE = `Page 1 of ${String(PAGE_COUNT)}`;
const PAGE_ON_THE_LINE = new RegExp(
  `^· (${FIRST_PAGE}|1 of ${String(PAGE_COUNT)})$`,
);
const LANDSCAPE_TABLET = { width: 1180, height: 820 };
const MENU_RULE_INSETS: Readonly<Partial<Record<Platform, string>>> = {
  android: "12px",
  ios: "-4px",
  linux: "-6px",
};
const CAPSULE_INLINE_PADDING = "12px";
const BESIDE_CAPSULE_PX = 16;
const IOS_MENU_MAX_PX = 320;
const MIRRORED = "-1 1";
const CONTROLS_HIDE_AFTER_MS = 3000;
const FRAME_MS = 16;
const CONTROLS_PAUSE_AHEAD_MS = 500;
const SHEET_SLIDE_MS = 500;
const TAP_BESIDE_MS = 20;
const LONG_BOOK_TITLE =
  "Volume 3 · Letters from Across the Northern Sea, Written Every Winter by the Lighthouse Keeper";
const LONG_SERIES_TITLE = "The Lighthouse Keepers of the Northern Sea";
const STRIP_PAGE_SIZE = { width: 800, height: 2400 };
const SECONDS_PER_PAGE = 15;
const NO_TINT = "none";
const STATUS_BAR_PX = 24;
const GESTURE_BAR_PX = 24;
const ANDROID_TOP_BAR_PX = 64;
const ANDROID_BOTTOM_BAR_BLOCK_PX = 8;
const SQUARE = "0px";
const CENTRED_WITHIN_PX = 1;
const EN_XA_LEFT_TO_RIGHT = "⟦Ļéƒţ ţö ŕíĝĥţ······⟧";
const NO_BORDER = "0px";
const NO_SHADOW = "none";

let shownInFolder: string[] = [];

test.beforeEach(() => {
  shownInFolder = [];
});

test.use({
  backend: {
    ...readerBackend(DEFAULT_BACKEND),
    showBookInFolder: (book) => {
      shownInFolder = [...shownInFolder, book];
      return null;
    },
  },
});

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function topBar(page: Page): Locator {
  return page.locator("main > header");
}

function bottomBar(page: Page): Locator {
  return page.locator("main > div:has(input[type=range]) > div");
}

async function provideSystemBars(page: Page): Promise<void> {
  await page.evaluate(
    ([top, bottom]) => {
      const root = document.documentElement.style;
      root.setProperty("--system-inset-top", `${String(top)}px`);
      root.setProperty("--system-inset-bottom", `${String(bottom)}px`);
    },
    [STATUS_BAR_PX, GESTURE_BAR_PX] as const,
  );
  await settle(page.getByRole("main"));
}

/** Chromium stretched a button's contents to its width only after 113, which phones that never update their web view still run. */
async function startButtonsAsOldWebViewsDo(button: Locator): Promise<void> {
  await button.evaluate((element) => {
    element.style.alignItems = "flex-start";
  });
}

function readerActions(page: Page): Locator {
  return page.getByRole("group", { name: "Reader actions" });
}

function quickSettings(page: Page): Locator {
  return page.getByRole("group", { name: "Quick settings" });
}

function textCentreOf(label: Locator): Promise<number> {
  return label.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const box = range.getBoundingClientRect();
    return box.left + box.width / 2;
  });
}

function controlBars(page: Page): Locator {
  return page.locator("main > header, main > div:has(input[type=range])");
}

async function expectControlsHidden(page: Page): Promise<void> {
  for (const bar of await controlBars(page).all()) {
    await expect(bar).toHaveCSS("opacity", "0");
  }
}

/** Waits for a sheet to have begun to close, as one with the clock stopped can't slide away before its time is run. */
async function expectClosing(sheet: Locator): Promise<void> {
  await expect(
    sheet.and(sheet.page().locator("[data-state=open]")),
  ).toHaveCount(0);
}

async function openBookBeforeControlsHide(page: Page): Promise<void> {
  await page.clock.install();
  await openBook(page);
  await stopTheClock(page, CONTROLS_PAUSE_AHEAD_MS);
}

interface FadeFrames {
  readonly fades: number;
  readonly backgroundAnimations: readonly string[];
  readonly fills: Readonly<Record<"start" | "middle" | "end", string[]>>;
}

interface HeldFade {
  readonly bars: readonly Element[];
  readonly motions: Animation[];
  readonly stopWatching: () => void;
}

/** Holds the bars' next fade in the step that starts it, so neither a slow test nor a stalled page can miss it. */
function holdNextFade(page: Page): Promise<JSHandle<HeldFade>> {
  return page.evaluateHandle(() => {
    const bars = [
      document.querySelector("main > header > div"),
      document.querySelector("main > div:has(input[type=range]) > div"),
    ].filter((bar) => bar !== null);
    const motions: Animation[] = [];
    const starts = new AbortController();
    const holdMotionsOfTheBars = (): void => {
      for (const motion of document.getAnimations()) {
        const target =
          motion.effect instanceof KeyframeEffect ? motion.effect.target : null;
        if (
          !motions.includes(motion) &&
          target !== null &&
          bars.some((bar) => target.contains(bar) || bar.contains(target))
        ) {
          motion.pause();
          motions.push(motion);
        }
      }
    };
    const changes = new MutationObserver(holdMotionsOfTheBars);
    changes.observe(document, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    for (const started of ["transitionrun", "animationstart"]) {
      document.addEventListener(started, holdMotionsOfTheBars, {
        signal: starts.signal,
      });
    }
    return {
      bars,
      motions,
      stopWatching: () => {
        changes.disconnect();
        starts.abort();
      },
    };
  });
}

async function fadeFrames(held: JSHandle<HeldFade>): Promise<FadeFrames> {
  await expect
    .poll(() => held.evaluate(({ motions }) => motions.length), {
      message: "the bars fade",
    })
    .toBeGreaterThan(0);
  return held.evaluate(({ bars, motions, stopWatching }) => {
    stopWatching();
    const targetOf = (animation: Animation): Element | null =>
      animation.effect instanceof KeyframeEffect
        ? animation.effect.target
        : null;
    const fades = motions.filter((animation) => {
      const target = targetOf(animation);
      return target !== null && bars.some((bar) => target.contains(bar));
    });
    const animatesBackground = (animation: Animation): boolean => {
      if (animation instanceof CSSTransition) {
        return animation.transitionProperty.startsWith("background");
      }
      return (
        animation.effect instanceof KeyframeEffect &&
        animation.effect
          .getKeyframes()
          .some((frame) =>
            Object.keys(frame).some((key) => key.startsWith("background")),
          )
      );
    };
    const backgroundAnimations = motions
      .filter((animation) => {
        const target = targetOf(animation);
        return (
          target !== null &&
          bars.some((bar) => bar.contains(target)) &&
          animatesBackground(animation)
        );
      })
      .map((animation) => targetOf(animation)?.outerHTML.slice(0, 80) ?? "");
    const fillsAt = (share: number): string[] => {
      for (const fade of fades) {
        const { endTime = 0 } = fade.effect?.getComputedTiming() ?? {};
        fade.currentTime = Math.min(
          Number(endTime) * share,
          Number(endTime) - 1,
        );
      }
      return bars.map((bar) => getComputedStyle(bar).backgroundColor);
    };
    const start = fillsAt(0);
    const middle = fillsAt(0.5);
    const end = fillsAt(1);
    for (const motion of motions) {
      if (fades.includes(motion)) {
        motion.finish();
      } else {
        motion.play();
      }
    }
    return {
      fades: fades.length,
      backgroundAnimations,
      fills: { start, middle, end },
    };
  });
}

async function chooseSolidBars(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.solidReaderBars", "on");
  });
}

function spillsOf(within: Locator): Promise<string[]> {
  return within.evaluate((found) => {
    const edge = found.getBoundingClientRect();
    return [...found.querySelectorAll("*")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const isShown = getComputedStyle(element).visibility !== "hidden";
        return (
          isShown &&
          box.width > 0 &&
          (box.left < Math.max(0, edge.left - 1) ||
            box.right > Math.min(innerWidth, edge.right + 1))
        );
      })
      .map((element) => element.outerHTML.slice(0, 80));
  });
}

function blurOf(locator: Locator): Promise<string> {
  return locator.evaluate(
    (element) => getComputedStyle(element).backdropFilter,
  );
}

function backingOf(bar: Locator): Promise<{
  image: string;
  blur: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
}> {
  return bar.evaluate((element) => {
    const drawn = element.getBoundingClientRect();
    const backing = getComputedStyle(element, "::before");
    const top = drawn.top + Number.parseFloat(backing.top);
    const left = drawn.left + Number.parseFloat(backing.left);
    return {
      image: backing.backgroundImage,
      blur: backing.backdropFilter,
      top,
      bottom: top + Number.parseFloat(backing.height),
      left,
      right: left + Number.parseFloat(backing.width),
    };
  });
}

async function overlappingTargets(
  controls: readonly Locator[],
): Promise<unknown[]> {
  const targets = await Promise.all(
    controls.map(async (control) => {
      const box = await boxOf(control);
      const middle = box.x + box.width / 2;
      return {
        start: middle - ANDROID_TARGET_PX / 2,
        end: middle + ANDROID_TARGET_PX / 2,
      };
    }),
  );
  return targets.flatMap((target, index) =>
    targets
      .slice(index + 1)
      .filter((other) => other.start < target.end && target.start < other.end),
  );
}

async function openStrip(page: Page): Promise<void> {
  await page.addInitScript((series) => {
    localStorage.setItem(`omnileaf.stripFound.${series}`, "seen");
    localStorage.setItem("omnileaf.readerGuide.strip", "seen");
  }, BOOK_SERIES_ID);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-strip]")).toBeVisible();
}

async function holdFingerOn(page: Page, control: Locator): Promise<void> {
  const box = await boxOf(control);
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
}

function comingSoonTooltip(page: Page, feature: string): Locator {
  return page
    .locator("[data-tooltip-content]")
    .filter({ hasText: `${feature} · coming soon` });
}

test.describe("the reader's bars on a phone", { tag: "@native" }, () => {
  test("draws the way back as the phone's own back button", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);

    const back = topBar(page).getByRole("link", { name: BACK_TO_SERIES });
    const box = await boxOf(back);

    await expect(back.locator("[data-icon]")).toHaveAttribute(
      "data-icon",
      platform === "ios" ? "chevron-left" : "arrow-left",
    );
    const side = platform === "ios" ? IOS_BAR_BUTTON_PX : ANDROID_BUTTON_PX;
    expect([box.width, box.height]).toEqual([side, side]);
    if (platform === "android") {
      expect(await targetOf(back)).toEqual({
        width: ANDROID_TARGET_PX,
        height: ANDROID_TARGET_PX,
      });
      const padding = (ANDROID_TARGET_PX - ANDROID_BUTTON_PX) / 2;
      await page.touchscreen.tap(box.x - padding + 1, box.y + box.height / 2);
      await expect(page).toHaveURL(new RegExp(`/series/${BOOK_SERIES_ID}$`));
    }
  });

  test("sets Android's ▾ 2px after the book's name and 2px before its page, as Jump to a book's board does", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);

    const title = topBar(page).getByRole("button", { name: /Jump to a book/ });
    const name = await boxOf(title.getByText(BOOK_TITLE, { exact: true }));
    const chevron = await boxOf(title.locator('[data-icon="chevron-down"]'));
    const pageText = title.getByText(PAGE_ON_THE_LINE);
    const count = await boxOf(pageText);
    const countStart = await pageText.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).paddingInlineStart),
    );

    expect(chevron.x - (name.x + name.width)).toBeCloseTo(BOOK_LINE_GAP_PX, 1);
    expect(count.x + countStart - (chevron.x + chevron.width)).toBeCloseTo(
      BOOK_LINE_GAP_PX,
      1,
    );
  });

  test("floats the iPhone's title between the back circle and one glass capsule of actions", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const title = topBar(page).getByRole("button", { name: "Jump to a book" });
    const actions = readerActions(page);

    await expect(title).toContainText(BOOK_SERIES_TITLE);
    await expect(title).toContainText(BOOK_TITLE);
    await expect(title).toContainText(`· ${FIRST_PAGE}`);
    await expect(actions.getByRole("button")).toHaveCount(3);
    for (const name of [
      "Bookmark this page",
      "Reading settings",
      READER_MORE,
    ]) {
      await expect(
        actions.getByRole("button", { name, exact: true }),
      ).toBeVisible();
    }
    expect(await blurOf(actions)).not.toBe(NO_BLUR);
  });

  test("keeps every floating bar 16 from an iPhone's edges", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "iPhones only");
    await openBook(page);
    const width = viewportOf(page).width;

    const back = await boxOf(topBar(page).getByRole("link").first());
    const actions = await boxOf(readerActions(page));

    expect(back.x).toBeCloseTo(IOS_BAR_EDGE_PX, 0);
    expect(width - (actions.x + actions.width)).toBeCloseTo(IOS_BAR_EDGE_PX, 0);
  });

  test("backs the iPhone's title with the page ground, blurred, from the top of the screen to below the bar", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const title = await boxOf(
      topBar(page).getByRole("button", { name: "Jump to a book" }),
    );
    const backing = await backingOf(topBar(page).locator("> div"));

    expect(backing.image).toContain(
      await tokenColour(page, "--background", READER_THEME),
    );
    expect(backing.blur).not.toBe(NO_BLUR);
    expect(backing.top).toBeLessThanOrEqual(0);
    expect(backing.bottom).toBeGreaterThan(title.y + title.height);
    expect([backing.left, backing.right]).toEqual([0, viewportOf(page).width]);
  });

  test("names the iPhone's title by the words it shows before saying it jumps to a book", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const title = topBar(page).getByRole("button", { name: /Jump to a book/ });

    await expect(title).toHaveAccessibleName(
      new RegExp(
        `^${BOOK_SERIES_TITLE}\\s*${BOOK_TITLE}\\s*· ${FIRST_PAGE}.*Jump to a book$`,
      ),
    );
  });

  test("sets the iPhone's quick settings above the pages, each in its own glass capsule", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const settings = quickSettings(page);
    const pages = page.getByRole("group", { name: "Pages" });
    const twoPages = settings.getByRole("button", { name: "Two pages" });

    expect(await blurOf(settings)).not.toBe(NO_BLUR);
    expect(await blurOf(pages)).not.toBe(NO_BLUR);
    const above = await boxOf(settings);
    expect(above.y + above.height).toBeLessThan((await boxOf(pages)).y);
    const toggle = await boxOf(twoPages);
    expect(toggle.width).toBe(toggle.height);
  });

  test("words the iPhone's quick settings in 17-point type at weight 510, as its toolbar items are", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const direction = quickSettings(page).getByRole("button", {
      name: /^Left to right/,
    });

    await expect(direction).toHaveCSS("font-size", "17px");
    await expect(direction).toHaveCSS("font-weight", "510");
  });

  test("lays the iPhone's back, actions, quick settings and pages on one reader glass", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const glass = await page.getByRole("main").evaluate((reader) => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--native-color-reader-bar-fill)";
      reader.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    });
    const surfaces = [
      page.getByRole("link", { name: /^Back to/ }),
      readerActions(page),
      quickSettings(page),
      page.getByRole("group", { name: "Pages" }),
    ];

    expect(glass).toBe("rgba(0, 0, 0, 0.61)");
    for (const surface of surfaces) {
      await expect(surface).toHaveCSS("background-color", glass);
    }
  });

  test("draws the iPhone's page slider thumb as a 38 by 24 white pill", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const thumb = page
      .getByRole("group", { name: "Pages" })
      .locator("[data-progress-thumb]");
    const drawn = await boxOf(thumb);

    expect([drawn.width, drawn.height]).toEqual([38, 24]);
    await expect(thumb).toHaveCSS("background-color", "oklch(1 0 0)");
  });

  test("lets a tap beside or between the iPhone's bottom capsules reach the page", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);
    const settings = await boxOf(quickSettings(page));
    const pages = await boxOf(page.getByRole("group", { name: "Pages" }));
    const points = [
      {
        x: settings.x - BESIDE_CAPSULE_PX,
        y: settings.y + settings.height / 2,
      },
      {
        x: settings.x + settings.width / 2,
        y: (settings.y + settings.height + pages.y) / 2,
      },
    ];

    const caught = await page.evaluate(
      (taps) =>
        taps.map(
          ({ x, y }) =>
            document
              .elementFromPoint(x, y)
              ?.closest("main > div:has(input[type=range])") ?? null,
        ),
      points,
    );

    expect(caught).toEqual([null, null]);
  });

  test("lays the iPhone's nearby pages on a glass plate as wide as the pages capsule", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);
    const pages = page.getByRole("group", { name: "Pages" });

    await pages.getByRole("slider").focus();
    const plate = page
      .getByRole("list", { name: "Nearby pages" })
      .locator("..");
    await expect(plate).toBeVisible();

    await expect(plate).not.toHaveCSS("background-color", CLEAR);
    expect(await blurOf(plate)).not.toBe(NO_BLUR);
    expect((await boxOf(plate)).width).toBeCloseTo(
      (await boxOf(pages)).width,
      0,
    );
  });

  test("words the iPhone's title from whole messages in a longer language, its page as the line draws it", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await page.setViewportSize(LARGE_IPHONE);
    await openBook(page);

    const title = topBar(page).locator("button[aria-keyshortcuts=G]:visible");

    const pageText = title.getByText(/^⟦·/);
    await expect(pageText).toBeVisible();
    const drawn = (await pageText.textContent())?.trim() ?? "";
    const named = (await title.getAttribute("aria-label")) ?? "";

    expect(
      named.startsWith(`⟦${BOOK_SERIES_TITLE} ${BOOK_TITLE} ${drawn}, `),
    ).toBe(true);
    expect(named.endsWith("⟧")).toBe(true);
  });

  test("draws no plate behind the phone's Reading settings while its sheet is open", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const settings = topBar(page).getByRole("button", {
      name: "Reading settings",
      exact: true,
    });

    await pressControl(settings);
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await settle(settings);

    await expect(settings).toHaveCSS("background-color", CLEAR);
  });

  test("counts the pages on glass while the iPhone's bars hide", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    await page.getByRole("button", { name: "Hide the controls" }).click();

    const count = page
      .locator("main > div[aria-hidden=true] > span")
      .filter({ hasText: "/" });
    await expect(count).toHaveText(`1 / ${String(PAGE_COUNT)}`);
    expect(await blurOf(count)).not.toBe(NO_BLUR);
    await expect(count).toHaveCSS(
      "padding-inline-start",
      CAPSULE_INLINE_PADDING,
    );
  });

  test("opens the iPhone's More as a menu headed by the page and the book", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    await pressControl(
      readerActions(page).getByRole("button", { name: READER_MORE }),
    );

    const menu = page.getByRole("menu");
    const actions = menu.getByRole("group", {
      name: new RegExp(`^${FIRST_PAGE}\\s*${BOOK_TITLE}$`),
    });
    for (const name of [...MORE_ACTIONS, "Show in Files", BACK_TO_LIBRARY]) {
      await expect(
        actions.getByRole("menuitem", { name, exact: true }),
      ).toBeVisible();
    }
    const first = actions.getByRole("menuitem").first();
    const rounding = await first.evaluate(
      (item) => getComputedStyle(item).borderTopLeftRadius,
    );
    const last = actions.getByRole("menuitem").last();
    await expect(first).toHaveCSS(
      "border-top-left-radius",
      await last.evaluate(
        (item) => getComputedStyle(item).borderBottomLeftRadius,
      ),
    );
    expect(rounding).not.toBe("0px");
    await expect(menu.getByRole("separator")).toHaveCSS(
      "border-top-color",
      await tokenColour(page, "--native-color-menu-rule", READER_THEME),
    );
  });

  test("opens the iPhone's Light as a sheet half the screen tall that leaves the page undimmed", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    await pressControl(
      quickSettings(page).getByRole("button", { name: "Light" }),
    );
    const sheet = page.getByRole("dialog", {
      name: "Light, for this reader only",
    });
    await settle(sheet);

    await expect(page.locator("[data-dialog-overlay]")).toHaveCSS(
      "background-color",
      CLEAR,
    );
    const { height } = await boxOf(sheet);
    expect(height).toBeCloseTo(viewportOf(page).height / 2, 0);
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
  });

  test("sets the iPhone's light sliders beside their names on one plate", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPhone's Light sheet");
    await openBook(page);
    await pressControl(
      quickSettings(page).getByRole("button", { name: "Light" }),
    );
    const sheet = page.getByRole("dialog", {
      name: "Light, for this reader only",
    });
    await settle(sheet);
    const card = await boxOf(sheet.locator("[data-light-card]"));

    await expect(sheet.locator("[data-light-card]")).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-sheet-group", READER_THEME),
    );
    for (const name of ["Brightness", "Warmth"]) {
      const words = await boxOf(sheet.getByText(name, { exact: true }));
      const slider = await boxOf(sheet.getByRole("slider", { name }));

      expect(slider.x).toBeGreaterThan(words.x + words.width);
      expect(slider.y + slider.height / 2).toBeCloseTo(
        words.y + words.height / 2,
        0,
      );
      expect(slider.x + slider.width).toBeLessThan(card.x + card.width);
    }
  });

  test("outlines the iPhone's AUTO mark in the controls' grey", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPhone's quick settings");
    await openBook(page);

    await expect(
      quickSettings(page).getByText("AUTO", { exact: true }),
    ).toHaveCSS(
      "border-top-color",
      await tokenColour(page, "--secondary-text", READER_THEME),
    );
  });

  test("keeps the iPhone's bars on screen at the largest text in a longer language", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    const bars = page.locator(
      "main > header, main > div:has(input[type=range])",
    );
    await expect(bars.first()).toBeVisible();

    const spilling = await bars.evaluateAll((found) =>
      found
        .flatMap((bar) => [...bar.querySelectorAll("*")])
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && (box.left < 0 || box.right > innerWidth);
        })
        .map((element) => element.outerHTML.slice(0, 80)),
    );

    expect(spilling).toEqual([]);
  });

  test("draws Android's bar actions as plain icons in the main ink with a 48 dp target", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const main = await tokenColour(page, "--foreground", READER_THEME);

    for (const name of [
      "Bookmark this page",
      "Reading settings",
      READER_MORE,
    ]) {
      const action = topBar(page).getByRole("button", { name, exact: true });
      const box = await boxOf(action);
      const icon = await boxOf(action.locator("[data-icon]"));

      expect([box.width, box.height]).toEqual([
        ANDROID_BUTTON_PX,
        ANDROID_BUTTON_PX,
      ]);
      expect(await targetOf(action)).toEqual({
        width: ANDROID_TARGET_PX,
        height: ANDROID_TARGET_PX,
      });
      expect([icon.width, icon.height]).toEqual([
        ANDROID_ICON_PX,
        ANDROID_ICON_PX,
      ]);
      await expect(action).toHaveCSS("color", main);
      await expect(action).toHaveCSS("background-color", CLEAR);
    }
  });

  test("draws Android's bar actions in the muted ink once Solid bars is on", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await chooseSolidBars(page);
    await openBook(page);
    const muted = await tokenColour(page, "--secondary-text", READER_THEME);

    for (const name of [
      "Bookmark this page",
      "Reading settings",
      READER_MORE,
    ]) {
      await expect(
        topBar(page).getByRole("button", { name, exact: true }),
      ).toHaveCSS("color", muted);
    }
  });

  test("gives Android's coming-soon bar action no tint while pressed", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const bookmark = topBar(page).getByRole("button", {
      name: "Bookmark this page",
      exact: true,
    });
    await expect(bookmark).toHaveAttribute("aria-disabled", "true");
    const box = await boxOf(bookmark);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();

    await expect(bookmark).toHaveCSS("background-image", NO_TINT);
    await page.mouse.up();
  });

  test("keeps the top bar's buttons as they are while the first page draws on a phone", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const seen = { first: null as Element | null };
      Object.assign(window, { firstBack: seen });
      new MutationObserver((_changes, observer) => {
        seen.first = document.querySelector("main > header a[href]");
        if (seen.first !== null) {
          observer.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await openBook(page);

    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await framesPassed(page);

    const isFirstKept = await page.evaluate(
      () =>
        (window as { firstBack?: { first: Element | null } }).firstBack?.first
          ?.isConnected,
    );
    expect(isFirstKept).toBe(true);
  });

  test("goes back on a tap of the way back that began before the first page was drawn", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.longPress", "long");
    });
    let letPagesThrough = (): void => undefined;
    const pagesHeld = new Promise<void>((resolve) => {
      letPagesThrough = resolve;
    });
    await servePages(page, () => pagesHeld);
    await page.goto(`/read/${BOOK_ID}`);
    const box = await boxOf(
      topBar(page).getByRole("link", { name: BACK_TO_SERIES }),
    );
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });

    letPagesThrough();
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await framesPassed(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });

    await expect(page).toHaveURL(new RegExp(`/series/${BOOK_SERIES_ID}$`));
  });

  test("names Android's coming-soon bar action in a tooltip once a finger is held on it", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const bookmark = topBar(page).getByRole("button", {
      name: "Bookmark this page",
      exact: true,
    });

    await holdFingerOn(page, bookmark);

    await expect(comingSoonTooltip(page, "Bookmark this page")).toBeVisible();
  });

  test("tints Android's chapter links while pressed", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    const next = page.getByRole("link", { name: /^Next chapter/ });
    const box = await boxOf(next);

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();

    await expect(next).not.toHaveCSS("background-image", NO_TINT);
  });

  for (const choice of ["Left to right", "Right to left"] as const) {
    test(`centres Android's direction label under its icon once ${choice} is chosen`, async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openBook(page);
      const direction = quickSettings(page).getByRole("button", {
        name: /to (left|right)/,
      });

      await pressControl(direction);
      await page
        .getByRole("menuitemradio", { name: choice, exact: true })
        .click();

      const icon = await boxOf(direction.locator("[data-icon]"));
      const label = direction
        .getByText(choice, { exact: true })
        .filter({ visible: true });
      await expect
        .poll(async () =>
          Math.abs((await textCentreOf(label)) - (icon.x + icon.width / 2)),
        )
        .toBeLessThanOrEqual(CENTRED_WITHIN_PX);
    });
  }

  test("keeps Android's quick settings strip the same height once a fixed direction drops the AUTO mark, at the largest text in a longer language", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openBook(page);
    const strip = page.getByRole("group", { name: /Ǫûíçķ šéţţíñĝš/ });
    const automaticHeight = (await boxOf(strip)).height;

    await pressControl(
      strip.getByRole("button", { name: EN_XA_LEFT_TO_RIGHT }),
    );
    await page
      .getByRole("menuitemradio", { name: EN_XA_LEFT_TO_RIGHT, exact: true })
      .click();

    await expect(page.getByRole("menu")).toBeHidden();
    expect((await boxOf(strip)).height).toBe(automaticHeight);
  });

  test("runs Android's bars edge to edge, see-through, past the status and gesture bars, as the boards draw them", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    await provideSystemBars(page);
    const { width, height } = viewportOf(page);
    const container = await tokenColour(
      page,
      "--native-color-reader-bar-fill",
      READER_THEME,
    );

    const top = await boxOf(topBar(page).locator("> div"));
    const bottom = await boxOf(bottomBar(page));

    expect(top).toEqual({
      x: 0,
      y: 0,
      width,
      height: STATUS_BAR_PX + ANDROID_TOP_BAR_PX,
    });
    expect([bottom.x, bottom.width, bottom.y + bottom.height]).toEqual([
      0,
      width,
      height,
    ]);
    await expect(topBar(page).locator("> div")).toHaveCSS(
      "padding-top",
      `${String(STATUS_BAR_PX)}px`,
    );
    await expect(bottomBar(page)).toHaveCSS(
      "padding-bottom",
      `${String(GESTURE_BAR_PX + ANDROID_BOTTOM_BAR_BLOCK_PX)}px`,
    );
    for (const bar of [topBar(page).locator("> div"), bottomBar(page)]) {
      await expect(bar).toHaveCSS("border-top-left-radius", SQUARE);
      await expect(bar).toHaveCSS("border-top-width", NO_BORDER);
      await expect(bar).toHaveCSS("box-shadow", NO_SHADOW);
      await expect(bar).toHaveCSS("background-color", container);
    }
  });

  test("fills Android's bars with the container colour once Solid bars is on", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await chooseSolidBars(page);
    await openBook(page);
    const container = await tokenColour(
      page,
      "--native-color-top-bar-scrolled",
      READER_THEME,
    );

    for (const bar of [topBar(page).locator("> div"), bottomBar(page)]) {
      await expect(bar).toHaveCSS("background-color", container);
    }
  });

  test("keeps Android's see-through fill at the start, middle and end of the bars' fade out and back in, with nothing animating their background", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBookBeforeControlsHide(page);
    const fill = await tokenColour(
      page,
      "--native-color-reader-bar-fill",
      READER_THEME,
    );

    const hideFade = await holdNextFade(page);
    await page.getByRole("button", { name: "Hide the controls" }).click();
    const hiding = await fadeFrames(hideFade);
    await expectControlsHidden(page);
    const showFade = await holdNextFade(page);
    await page.getByRole("button", { name: "Show the controls" }).click();
    const showing = await fadeFrames(showFade);

    for (const fade of [hiding, showing]) {
      expect(fade.fades).toBeGreaterThan(0);
      expect(fade.backgroundAnimations).toEqual([]);
      expect(fade.fills).toEqual({
        start: [fill, fill],
        middle: [fill, fill],
        end: [fill, fill],
      });
    }
  });

  test("opens Android's More as a sheet of 56 dp rows under the book, its series and page", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);

    await pressControl(topBar(page).getByRole("button", { name: READER_MORE }));
    const sheet = page.getByRole("dialog", { name: BOOK_TITLE });
    await settle(sheet);

    await expect(sheet).toContainText(`${BOOK_SERIES_TITLE} · ${FIRST_PAGE}`);
    const heading = sheet.getByRole("heading", { name: BOOK_TITLE });
    await expect(heading).toHaveCSS("font-size", ANDROID_SHEET_TITLE.size);
    await expect(heading).toHaveCSS("line-height", ANDROID_SHEET_TITLE.leading);
    await expect(heading).toHaveCSS("font-weight", ANDROID_SHEET_TITLE.weight);
    for (const name of [...MORE_ACTIONS, "Show the file", BACK_TO_LIBRARY]) {
      const row = sheet.getByRole("menuitem", { name, exact: true });
      expect((await boxOf(row)).height).toBe(ANDROID_ROW_PX);
    }
    const rule = sheet.getByRole("separator");
    await expect(rule).toHaveCount(1);
    await expect(rule).toHaveCSS(
      "border-top-color",
      await tokenColour(page, "--native-color-menu-rule", READER_THEME),
    );
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the Android phone's More sheet in the ${colorScheme} theme`, async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await page.emulateMedia({ colorScheme });
      await openBook(page);
      await pressControl(
        topBar(page).getByRole("button", { name: READER_MORE }),
      );
      await settle(page.getByRole("dialog", { name: BOOK_TITLE }));

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test("shows the book's file from the Android phone's More sheet and closes it", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);
    await pressControl(topBar(page).getByRole("button", { name: READER_MORE }));
    const sheet = page.getByRole("dialog", { name: BOOK_TITLE });
    await settle(sheet);

    await sheet.getByRole("menuitem", { name: "Show the file" }).click();

    await expect.poll(() => shownInFolder).toEqual([BOOK_ID]);
    await expect(sheet).toHaveCount(0);
  });

  test("centres the iPhone's Light title over its sheet in a longer language", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });
    await servePages(page);
    await page.goto(`/read/${BOOK_ID}`);
    await pressControl(
      page.locator("main [aria-haspopup=dialog][aria-pressed]:visible"),
    );
    const sheet = page.getByRole("dialog");
    await settle(sheet);

    const drawn = await boxOf(sheet);
    const title = await boxOf(sheet.getByRole("heading"));

    expect(title.x + title.width / 2).toBeCloseTo(drawn.x + drawn.width / 2, 0);
  });

  test("mirrors the phone's back arrow in right-to-left text", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios" && platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);

    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });

    await expect(
      topBar(page)
        .getByRole("link", { name: BACK_TO_SERIES })
        .locator("[data-icon]"),
    ).toHaveCSS("scale", MIRRORED);
  });

  test("spaces Android's bar buttons so no two 48 dp targets overlap", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBook(page);

    const overlaps = await overlappingTargets([
      topBar(page).getByRole("link", { name: BACK_TO_SERIES }),
      ...["Bookmark this page", "Reading settings", READER_MORE].map((name) =>
        topBar(page).getByRole("button", { name, exact: true }),
      ),
    ]);

    expect(overlaps).toEqual([]);
  });

  test("keeps Android's bars up on More once Escape closes its sheet, and lets them hide when focus leaves", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBookBeforeControlsHide(page);
    const more = topBar(page).getByRole("button", { name: READER_MORE });
    await more.click();
    const sheet = page.getByRole("dialog", { name: BOOK_TITLE });
    await expect(sheet).toBeVisible();
    await page.clock.runFor(SHEET_SLIDE_MS);
    await expect(sheet.locator(":focus")).toBeAttached();
    await page.mouse.move(
      viewportOf(page).width / 2,
      (await boxOf(sheet)).y / 2,
    );

    await page.keyboard.press("Escape");
    await expectClosing(sheet);
    await page.clock.runFor(SHEET_SLIDE_MS);
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
    await page.clock.runFor(CONTROLS_HIDE_AFTER_MS + FRAME_MS);
    for (const bar of await controlBars(page).all()) {
      await expect(bar).not.toHaveClass(/opacity-0/);
    }
    await more.blur();
    await page.clock.runFor(CONTROLS_HIDE_AFTER_MS + FRAME_MS);

    await expectControlsHidden(page);
  });

  test("lets Android's bars hide again once More's sheet closes with a tap beside it", async ({
    page,
    platform,
  }) => {
    if (platform !== "android") {
      test.skip();
      return;
    }
    await openBookBeforeControlsHide(page);
    const more = topBar(page).getByRole("button", { name: READER_MORE });
    await more.click();
    const sheet = page.getByRole("dialog", { name: BOOK_TITLE });
    await expect(sheet).toBeVisible();
    await page.clock.runFor(SHEET_SLIDE_MS);
    await expect(sheet.locator(":focus")).toBeAttached();

    await page.mouse.click(
      viewportOf(page).width / 2,
      (await boxOf(sheet)).y / 2,
    );
    await page.clock.runFor(TAP_BESIDE_MS);
    await expectClosing(sheet);
    await page.clock.runFor(SHEET_SLIDE_MS);
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
    await page.clock.runFor(CONTROLS_HIDE_AFTER_MS + FRAME_MS);

    await expectControlsHidden(page);
  });

  test("floats an iPad's buttons and slider inside the screen's edges with rounded corners", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "only an iPad floats them");
    await page.setViewportSize(TABLET);
    await openBook(page);

    for (const bar of [
      topBar(page).getByRole("link", { name: BACK_TO_SERIES }),
      readerActions(page),
      page.getByRole("group", { name: "Pages" }),
    ]) {
      expect((await boxOf(bar)).x).toBeGreaterThan(0);
      await expect(bar).not.toHaveCSS("border-top-left-radius", SQUARE);
    }
  });

  test("spans an Android tablet's screen with the top bar", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "an iPad's bars float");
    await page.setViewportSize(TABLET);
    await openBook(page);

    const top = topBar(page).locator("> div");
    const { x, width } = await boxOf(top);
    expect([x, width]).toEqual([0, TABLET.width]);
    await expect(top).toHaveCSS("border-top-left-radius", SQUARE);
  });

  test("opens More as a menu on a tablet and as a sheet in a desktop window as wide, and groups only an iPad's buttons", async ({
    page,
    platform,
  }) => {
    const groups = platform === "ios" ? 1 : 0;
    const [opened, other] =
      platform === undefined
        ? (["dialog", "menu"] as const)
        : (["menu", "dialog"] as const);
    await page.setViewportSize(TABLET);
    await openBook(page);

    await expect(readerActions(page)).toHaveCount(groups);
    await expect(page.getByRole("group", { name: "Pages" })).toHaveCount(
      groups,
    );
    const slab = expect(topBar(page).locator("> div"));
    await (platform === "ios" ? slab : slab.not).toHaveCSS(
      "background-color",
      CLEAR,
    );
    await pressControl(page.getByRole("button", { name: READER_MORE }));
    await expect(page.getByRole(opened)).toBeVisible();
    await expect(page.getByRole(other)).toHaveCount(0);
  });

  test("draws the rule in More's menu on a landscape tablet as its platform does", async ({
    page,
    platform,
  }) => {
    await page.setViewportSize(LANDSCAPE_TABLET);
    await openBook(page);

    await pressControl(page.getByRole("button", { name: READER_MORE }));

    const menu = page.getByRole("menu");
    const rule = menu.getByRole("separator");
    await expect(rule).toHaveCSS(
      "border-top-color",
      await menu.evaluate((within) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--border)";
        within.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      }),
    );
    const inset = MENU_RULE_INSETS[platform ?? "linux"] ?? "none";
    await expect(rule).toHaveCSS("margin-left", inset);
    await expect(rule).toHaveCSS("margin-right", inset);
  });
});

test.describe(
  "the iPhone's title and More menu for a long title",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          title: LONG_BOOK_TITLE,
        }),
      },
    });

    test("keeps the menu no wider than iOS draws one, inside the screen, at the largest text in a longer language", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await page.addInitScript(() => {
        window.localStorage.setItem("omnileaf.language", "en-XA");
      });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);

      await pressControl(
        page.locator("main > header [aria-haspopup=menu]:visible"),
      );
      const menu = page.getByRole("menu");
      await settle(menu);

      expect((await boxOf(menu)).width).toBeLessThanOrEqual(IOS_MENU_MAX_PX);
      expect(await spillsOf(menu)).toEqual([]);
    });

    test("keeps the page count whole beside the long title", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);

      const count = topBar(page)
        .getByRole("button", { name: /Jump to a book/ })
        .getByText(`· ${FIRST_PAGE}`);

      await expect(count).toBeVisible();
      expect(
        await count.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    });
  },
);

const USUAL_BOOKS = [
  { title: "Chapter 12", page: 41, pageCount: 64 },
  { title: "Volume 3", page: 14, pageCount: 192 },
] as const;
const PHONE_WIDTHS = [390, 360] as const;

for (const book of USUAL_BOOKS) {
  test.describe(
    `Android's top app bar reading ${book.title}`,
    { tag: "@native" },
    () => {
      test.use({
        backend: {
          ...readerBackend(DEFAULT_BACKEND),
          openBook: () => ({
            ...readerBook(
              {
                reading: { state: "started", page: book.page - 1 },
                startPage: book.page - 1,
              },
              book.pageCount,
            ),
            title: book.title,
          }),
        },
      });

      for (const width of PHONE_WIDTHS) {
        test(`draws ${book.title} whole beside its page on a ${String(width)} wide phone`, async ({
          page,
          platform,
        }) => {
          if (platform !== "android") {
            test.skip();
            return;
          }
          await page.setViewportSize({ width, height: 800 });
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          const title = topBar(page).getByRole("button", {
            name: /Jump to a book/,
          });
          const name = title.getByText(book.title, { exact: true });
          const pageText = title.getByText(
            new RegExp(
              `^· (Page ${String(book.page)} of ${String(book.pageCount)}|${String(book.page)} of ${String(book.pageCount)})$`,
            ),
          );
          await expect(pageText).toBeVisible();
          const line = await name.evaluate((element) => {
            const named = element.parentElement;
            const whole = named?.parentElement;
            return {
              nameNeeds: element.scrollWidth,
              besideName: (named?.offsetWidth ?? 0) - element.clientWidth,
              room: whole?.clientWidth ?? 0,
              isCut: element.scrollWidth > element.clientWidth,
            };
          });
          const pageBox = await boxOf(pageText);
          const fitsBesidePage =
            line.nameNeeds +
              line.besideName +
              BOOK_LINE_GAP_PX +
              pageBox.width <=
            line.room;

          expect(line.isCut).toBe(!fitsBesidePage);
        });
      }
    },
  );
}

async function drawnAndNamed(
  page: Page,
  width: number,
  scale: number,
): Promise<{ drawn: string; named: string }> {
  await page.setViewportSize({ width, height: 800 });
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await setAndroidFontSize(page, scale);
  const title = topBar(page).getByRole("button", { name: /Jump to a book/ });
  await expect(title).toBeVisible();
  await framesPassed(page);
  return title.evaluate((button: HTMLElement) => ({
    drawn: button.innerText.replace(/\s+/gu, " ").trim(),
    named: button.getAttribute("aria-label") ?? "",
  }));
}

test.describe(
  "the words Android's jump button draws, in its name",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          title: LONG_BOOK_TITLE,
        }),
      },
    });

    for (const scale of [1, LARGEST_TEXT_SCALE]) {
      test(`names the button with everything a long title's line draws at ${String(scale * 100)}% text`, async ({
        page,
        platform,
      }) => {
        if (platform !== "android") {
          test.skip();
          return;
        }
        const { drawn, named } = await drawnAndNamed(page, 390, scale);

        expect(named).toContain(drawn);
        expect(named).toContain("1 of 30");
      });
    }
  },
);

test.describe(
  "the words Android's jump button draws for a short name, in its name",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({ ...readerBook(NOT_STARTED), title: "Vol 3" }),
      },
    });

    test("names the button with everything a short title's line draws", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      const { drawn, named } = await drawnAndNamed(page, 390, 1);

      expect(named).toContain(drawn);
      expect(drawn).toContain(`· ${FIRST_PAGE}`);
    });
  },
);

test.describe(
  "the phones' book line in a longer language",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          title: LONG_BOOK_TITLE,
        }),
      },
    });

    for (const width of [390, 360]) {
      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`keeps every part of a long title's book line inside it in en-XA on a ${String(width)} wide phone at ${String(scale * 100)}% text`, async ({
          page,
          platform,
        }) => {
          if (
            platform === undefined ||
            !["ios", "android"].includes(platform) ||
            (platform === "ios" && scale !== 1)
          ) {
            test.skip();
            return;
          }
          await page.addInitScript(() => {
            window.localStorage.setItem("omnileaf.language", "en-XA");
          });
          await page.setViewportSize({ width, height: 800 });
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await setAndroidFontSize(page, scale);
          const title = topBar(page).locator(
            "button[aria-keyshortcuts=G]:visible",
          );
          await expect(title).toBeVisible();
          await framesPassed(page);

          const spills = await title.evaluate((button) => {
            const line = button.lastElementChild;
            if (line === null) {
              return ["no book line"];
            }
            const edge = line.getBoundingClientRect();
            return [...line.querySelectorAll(":scope > *")]
              .filter((part) => getComputedStyle(part).visibility !== "hidden")
              .flatMap((part) => {
                const box = part.getBoundingClientRect();
                return box.right > edge.right + 0.5 ||
                  box.left < edge.left - 0.5
                  ? [`${part.className} runs past the line`]
                  : [];
              });
          });

          expect(spills).toEqual([]);
        });
      }
    }
  },
);

test.describe(
  "Android's top app bar for a long book name",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          title: LONG_BOOK_TITLE,
        }),
      },
    });

    async function bookLineAt(page: Page, width: number, scale: number) {
      await page.setViewportSize({ width, height: 800 });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await setAndroidFontSize(page, scale);
      const title = topBar(page).getByRole("button", {
        name: /Jump to a book/,
      });
      const name = title.getByText(LONG_BOOK_TITLE, { exact: true });
      const pageText = title.getByText(PAGE_ON_THE_LINE);
      await expect(name).toBeAttached();
      await expect(pageText).toBeVisible();
      const cut = (element: Element) =>
        element.scrollWidth > element.clientWidth;
      const line = await boxOf(pageText);
      const button = await boxOf(title);
      return {
        isNameCut: await name.evaluate(cut),
        isPageCut: await pageText.evaluate(cut),
        overrun: line.x + line.width - (button.x + button.width),
      };
    }

    for (const width of [390, 360]) {
      test(`shortens a long book name and keeps its page number whole on a ${String(width)} wide phone`, async ({
        page,
        platform,
      }) => {
        if (platform !== "android") {
          test.skip();
          return;
        }
        const drawn = await bookLineAt(page, width, 1);

        expect(drawn).toMatchObject({ isNameCut: true, isPageCut: false });
        expect(drawn.overrun).toBeLessThanOrEqual(0);
      });
    }

    async function nameWidth(title: Locator): Promise<number> {
      return (await boxOf(title.getByText(LONG_BOOK_TITLE, { exact: true })))
        .width;
    }

    async function openAtLargestFontSize(
      page: Page,
      width: number,
    ): Promise<Locator> {
      await page.setViewportSize({ width, height: 800 });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);
      await setAndroidFontSize(page, LARGEST_TEXT_SCALE);
      const title = topBar(page).getByRole("button", {
        name: /Jump to a book/,
      });
      await expect(title).toBeVisible();
      return title;
    }

    for (const width of [390, 360]) {
      test(`gives a long book name at least its floor on a ${String(width)} wide phone at Android's largest font size`, async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "android", "the Android phone look");
        const title = await openAtLargestFontSize(page, width);

        expect(await nameWidth(title)).toBeGreaterThanOrEqual(NAME_FLOOR_PX);
      });
    }

    test("keeps the page beside a long book name on a 390 wide phone at Android's largest font size", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "android", "the Android phone look");
      const title = await openAtLargestFontSize(page, 390);

      await expect(title.getByText(PAGE_ON_THE_LINE)).toBeVisible();
    });

    for (const width of [360, 320]) {
      test(`leaves the page to the button's name on a ${String(width)} wide phone at the app's largest text over Android's`, async ({
        page,
        platform,
      }) => {
        test.skip(platform !== "android", "the Android phone look");
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.textSize", "largest");
        });
        const title = await openAtLargestFontSize(page, width);

        await expect(title.getByText(PAGE_ON_THE_LINE)).toHaveCount(0);
        expect(await nameWidth(title)).toBeGreaterThanOrEqual(NAME_FLOOR_PX);
        await expect(title).toHaveAccessibleName(new RegExp(FIRST_PAGE));
      });
    }
  },
);

test.describe(
  "the iPhone's title for a long book name",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          title: LONG_BOOK_TITLE,
        }),
      },
    });

    for (const width of [393, 320]) {
      for (const scale of [1, LARGEST_APP_TEXT_SCALE, LARGEST_TEXT_SCALE]) {
        test(`keeps the start of the name beside or without its page on a ${String(width)} wide iPhone at ${String(scale * 100)}% text`, async ({
          page,
          platform,
        }) => {
          test.skip(platform !== "ios", "iPhones only");
          await page.setViewportSize({ width, height: 800 });
          await setTextScale(page, scale);
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);

          const title = topBar(page).getByRole("button", {
            name: /Jump to a book/,
          });
          const name = title.getByText(LONG_BOOK_TITLE, { exact: true });
          const shownPage = title.getByText(PAGE_ON_THE_LINE);

          await expect
            .poll(async () => (await boxOf(name)).width)
            .toBeGreaterThanOrEqual(IOS_NAME_FLOOR_PX * scale - 1);
          for (const words of await shownPage.all()) {
            expect(await isCut(words)).toBe(false);
          }
          await expect(title).toHaveAccessibleName(
            new RegExp(String(PAGE_COUNT)),
          );
        });
      }
    }

    test("keeps the whole page beside the name while the name has room", async ({
      page,
      platform,
    }) => {
      test.skip(platform !== "ios", "iPhones only");
      await page.setViewportSize({ width: 393, height: 800 });
      await servePages(page);
      await page.goto(`/read/${BOOK_ID}`);

      await expect(
        topBar(page).getByText(`· ${FIRST_PAGE}`, { exact: true }),
      ).toBeVisible();
    });
  },
);

test.describe(
  "Android's top app bar for a long series name",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => ({
          ...readerBook(NOT_STARTED),
          seriesTitle: LONG_SERIES_TITLE,
        }),
      },
    });

    for (const width of [320, 360, 412]) {
      for (const scale of [1, LARGEST_TEXT_SCALE]) {
        test(`shortens it beside whole buttons on a ${String(width)} wide phone at ${String(scale * 100)}% text`, async ({
          page,
          platform,
        }) => {
          test.skip(platform !== "android", "the Android phone look");
          await page.setViewportSize({ width, height: 800 });
          await servePages(page);
          await page.goto(`/read/${BOOK_ID}`);
          await setAndroidFontSize(page, scale);
          const trigger = topBar(page).getByRole("button", {
            name: /Jump to a book/,
          });
          const name = trigger.getByText(LONG_SERIES_TITLE, { exact: true });
          await expect(name).toBeVisible();
          await startButtonsAsOldWebViewsDo(trigger);

          const [drawn, room] = await Promise.all([
            boxOf(name),
            boxOf(trigger),
          ]);
          const buttons = await topBar(page)
            .getByRole("button")
            .and(page.locator(":not([aria-label*='Jump to a book'])"))
            .filter({ visible: true })
            .evaluateAll((all) =>
              all.map((button) => {
                const {
                  left,
                  right,
                  width: across,
                } = button.getBoundingClientRect();
                return { left, right, across };
              }),
            );

          expect(drawn.x + drawn.width).toBeLessThanOrEqual(
            room.x + room.width,
          );
          expect(
            await name.evaluate(
              (element) => element.scrollWidth > element.clientWidth,
            ),
          ).toBe(true);
          expect(buttons.length).toBeGreaterThan(1);
          for (const button of buttons) {
            expect(button.left).toBeGreaterThanOrEqual(drawn.x + drawn.width);
            expect(button.right).toBeLessThanOrEqual(width);
            expect(button.across).toBeGreaterThanOrEqual(ANDROID_BUTTON_PX);
          }
        });
      }
    }
  },
);

test.describe(
  "the reader's bars on a phone over a long strip",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => {
          const book = readerBook(NOT_STARTED);
          return {
            ...book,
            pages: book.pages.map((stripPage) => ({
              ...stripPage,
              size: STRIP_PAGE_SIZE,
            })),
          };
        },
      },
    });

    test("plays the strip from a glass button inside the iPhone's Chapters capsule", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await openStrip(page);

      const play = page
        .getByRole("group", { name: "Chapters" })
        .getByRole("button", { name: "Start auto scroll" });
      const box = await boxOf(play);

      expect([box.width, box.height]).toEqual([
        IOS_BAR_BUTTON_PX,
        IOS_BAR_BUTTON_PX,
      ]);
      await expect(play.locator("[data-icon]")).toHaveAttribute(
        "data-icon",
        "play",
      );
    });

    test("spaces the Android phone's pager buttons so no two 48 dp targets overlap", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openStrip(page);

      const overlaps = await overlappingTargets([
        page.getByRole("link", { name: /^Previous chapter/ }),
        page.getByRole("button", { name: "Start auto scroll" }),
        page.getByRole("link", { name: /^Next chapter/ }),
      ]);

      expect(overlaps).toEqual([]);
    });
  },
);

test.describe("the iPhone's time left in the book", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      openBook: () => ({
        ...readerBook(NOT_STARTED),
        secondsPerPage: SECONDS_PER_PAGE,
      }),
    },
  });

  test("says the time left on a glass capsule in the bar's ink", async ({
    page,
    platform,
  }) => {
    if (platform !== "ios") {
      test.skip();
      return;
    }
    await openBook(page);

    const timeLeft = page.getByText(/left in this book/);

    expect(await blurOf(timeLeft)).not.toBe(NO_BLUR);
    await expect(timeLeft).toHaveCSS(
      "color",
      await tokenColour(page, "--native-color-on-top-bar", READER_THEME),
    );
  });
});

test.describe(
  "the Android phone's page slider in a long book",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...readerBackend(DEFAULT_BACKEND),
        openBook: () => readerBook(NOT_STARTED, LONG_BOOK_PAGES),
      },
    });

    test("keeps the slider's track as wide on the first page as on the last pair", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openBook(page);
      await pressControl(
        quickSettings(page).getByRole("button", { name: "Two pages" }),
      );
      const slider = page.getByRole("slider", { name: "Page" });
      const track = page.locator("[data-slider-root]");
      const firstWidth = (await boxOf(track)).width;

      await slider.fill(String(LAST_PAIR_END));

      await expect(page.locator("[data-reader-count]")).toHaveText(
        `${String(LAST_PAIR_END - 1)}–${String(LAST_PAIR_END)} / ${String(LONG_BOOK_PAGES)}`,
      );
      expect((await boxOf(track)).width).toBe(firstWidth);
    });
  },
);

test.describe(
  "the reader's bar tooltips the first time the bars show",
  { tag: "@native" },
  () => {
    test.use({ hasSeenReaderGuide: false });

    async function openBookUnderItsGuide(page: Page): Promise<void> {
      await openBook(page);
      await page.getByRole("button", { name: "Got it" }).click();
      await expectControlsHidden(page);
    }

    test("names Android's coming-soon bar action in a tooltip held as the bars first show", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openBookUnderItsGuide(page);
      await page.getByRole("button", { name: "Show the controls" }).click();
      const bookmark = topBar(page).getByRole("button", {
        name: "Bookmark this page",
        exact: true,
      });
      await expect(topBar(page)).toHaveCSS("opacity", "1");

      await holdFingerOn(page, bookmark);

      await expect(comingSoonTooltip(page, "Bookmark this page")).toBeVisible();
    });

    test("names the way back in a tooltip once the keyboard first reaches the hidden bars", async ({
      page,
    }) => {
      await openBookUnderItsGuide(page);
      const back = topBar(page).getByRole("link", { name: BACK_TO_SERIES });

      for (let step = 0; step < 12; step += 1) {
        if (await back.evaluate((link) => link === document.activeElement)) {
          break;
        }
        await page.keyboard.press("Tab");
        await framesPassed(page);
      }

      await expect(back).toBeFocused();
      await expect(
        page
          .locator("[data-tooltip-content]")
          .filter({ hasText: BACK_TO_SERIES }),
      ).toBeVisible();
    });
  },
);
