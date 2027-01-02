import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { variantClasses } from "#lib/components/ui/button/looks.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import { keepsToastsBelowTopBar } from "#lib/notices/toast-room.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { barOnScreen } from "../../../tests/components/bar-on-screen";
import { contrastOverLayers } from "../../../tests/components/composited-contrast";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import { PAGE_CELLS, READER_GROUNDS } from "./page-surface.ts";
import PageLoading from "./PageLoading.svelte";
import PageProblem from "./PageProblem.svelte";
import {
  READER_BACKGROUNDS,
  type ReaderBackground,
} from "./reader-settings.svelte.ts";
import { makesToastRoom } from "./toast-room.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };
const WIDE_WINDOWS = [
  ["a small tablet held upright", { width: 600, height: 960 }],
  ["a small tablet on its side", { width: 960, height: 600 }],
  ["a tablet held upright", { width: 800, height: 1280 }],
  ["a tablet on its side", { width: 1280, height: 800 }],
  ["a phone on its side", { width: 800, height: 360 }],
] as const;
const FAILED_PAGE = 14;

let takeBarsAway: () => void = () => undefined;

afterEach(() => {
  takeBarsAway();
  takeBarsAway = () => undefined;
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function showProblem(
  {
    failedPage,
    slowPage,
    isLate = false,
  }: { failedPage?: number; slowPage?: number; isLate?: boolean },
  platform: Platform = "android",
  size = PHONE,
) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  return render(PageProblem, {
    failedPage,
    retryingPage: undefined,
    slowPage,
    isLate,
    surface: "black",
    bookTitle: "Volume 3",
    onTryAgain: () => undefined,
    onNextPage: () => undefined,
    onFocusLeft: () => undefined,
  });
}

function drawn(element: Element | null | undefined): Element {
  if (element === null || element === undefined) {
    throw new Error("the page problem drew no such part");
  }
  return element;
}

function boxOf(element: Element | null | undefined): DOMRect {
  return drawn(element).getBoundingClientRect();
}

function sizeOf(element: Element | null | undefined): readonly number[] {
  const box = boxOf(element);
  return [box.width, box.height];
}

function colourOfClass(className: string): string {
  const probe = document.createElement("span");
  probe.className = className;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function metricsOf(element: Element): readonly string[] {
  const style = getComputedStyle(element);
  return [style.fontSize, style.lineHeight, style.fontWeight];
}

function gapsBetween(elements: readonly Element[]): readonly number[] {
  return elements
    .slice(1)
    .map(
      (element, index) => boxOf(element).top - boxOf(elements[index]).bottom,
    );
}

test("draws a page that can't be shown with a plain 48px muted Material glyph", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const media = screen.container.querySelector("[data-slot=empty-media]");
  const icon = media?.querySelector('[data-icon="image-off"]');

  expect(sizeOf(icon)).toEqual([48, 48]);
  expect(getComputedStyle(drawn(media)).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
  expect(getComputedStyle(drawn(icon)).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
});

test("sets a page that can't be shown's title as Android's 22px regular title", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const title = screen.getByRole("heading").element();

  expect(metricsOf(title)).toEqual(["22px", "28px", "400"]);
  expect(getComputedStyle(title).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("lets a page that can't be shown's words run 320px wide", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const words = screen.getByText(/^Page 15 may be damaged/).element();

  expect(boxOf(words.parentElement).width).toBe(320);
});

test("asks to try later for a page that came too late, never calling it damaged", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE, isLate: true });

  await expect.element(screen.getByText("Try again later.")).toBeVisible();
  expect(screen.getByText(/may be damaged/).query()).toBeNull();
});

test("spaces a page that can't be shown's icon, title, words and actions 16px apart", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const parts = [
    screen.container.querySelector("[data-slot=empty-media]"),
    screen.getByRole("heading").element(),
    screen.getByText(/^Page 15 may be damaged/).element(),
    screen.getByRole("button", { name: "Try again" }).element(),
  ].map(drawn);

  expect(gapsBetween(parts)).toEqual([16, 16, 16]);
});

test("draws Try again outlined in the muted ink and Next page filled, both 40px tall with 20px Material icons", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE });

  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();
  const next = screen.getByRole("button", { name: "Next page" }).element();

  expect(boxOf(tryAgain).height).toBe(40);
  expect(boxOf(next).height).toBe(40);
  expect(metricsOf(tryAgain)).toEqual(["14px", "20px", "500"]);
  expect(getComputedStyle(tryAgain).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
  expect(sizeOf(tryAgain.querySelector('[data-icon="refresh-cw"]'))).toEqual([
    20, 20,
  ]);
  expect(sizeOf(next.querySelector('[data-icon="chevron-right"]'))).toEqual([
    20, 20,
  ]);
});

function lookOf(element: Element | null): Readonly<Record<string, string>> {
  const style = getComputedStyle(drawn(element));
  return {
    size: sizeOf(element).join(" by "),
    metrics: metricsOf(drawn(element)).join(" "),
    corner: style.borderTopLeftRadius,
    edge: style.boxShadow,
    ink: style.color,
    ground: style.backgroundColor,
  };
}

async function problemLookAt(size: typeof PHONE) {
  const screen = await showProblem(
    { failedPage: FAILED_PAGE },
    "android",
    size,
  );
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();
  const next = screen.getByRole("button", { name: "Next page" }).element();
  const words = screen.getByText(/^Page 15 may be damaged/).element();
  return {
    icon: lookOf(screen.container.querySelector("[data-icon=image-off]")),
    title: lookOf(screen.getByRole("heading").element()),
    words: lookOf(words),
    tryAgain: lookOf(tryAgain),
    tryAgainIcon: lookOf(tryAgain.querySelector("[data-icon=refresh-cw]")),
    next: lookOf(next),
    nextIcon: lookOf(next.querySelector("[data-icon=chevron-right]")),
    gaps: gapsBetween([
      drawn(screen.container.querySelector("[data-slot=empty-media]")),
      screen.getByRole("heading").element(),
      words,
      tryAgain,
    ]),
  };
}

for (const [name, size] of WIDE_WINDOWS) {
  test(`draws a page that can't be shown on ${name} as an Android phone does`, async () => {
    const onPhone = await problemLookAt(PHONE);

    expect(await problemLookAt(size)).toEqual(onPhone);
  });

  test(`draws a slow page on ${name} as an Android phone does`, async () => {
    const lookAt = async (window: typeof PHONE) => {
      const { container } = await showLoading("android", window);
      return {
        indicator: lookOf(
          container.querySelector("[data-slot=loading-indicator]"),
        ),
        label: lookOf(container.querySelector("p")),
        gap: gapUnder(container, "loading-indicator"),
      };
    };
    const onPhone = await lookAt(PHONE);

    expect(await lookAt(size)).toEqual(onPhone);
  });
}

test("shows a page that can't be shown with a 41px accent icon and semibold words on an iPhone", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE }, "ios");

  const title = screen.getByRole("heading").element();
  const icon = screen.container.querySelector("[data-icon=image-off]");

  expect(getComputedStyle(title).fontWeight).toBe("590");
  expect(getComputedStyle(title).fontSize).toBe("22px");
  expect(sizeOf(icon)).toEqual([41, 41]);
  expect(getComputedStyle(drawn(icon)).color).toBe(
    colourOfClass("text-native-on-button-plain"),
  );
});

test("says a slow page is loading in the foreground ink", async () => {
  const screen = await showProblem({ slowPage: FAILED_PAGE });

  const label = screen.getByText("Loading page 15").element();

  expect(getComputedStyle(label).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("keeps a slow page's words muted on an iPhone", async () => {
  const screen = await showProblem({ slowPage: FAILED_PAGE }, "ios");

  const label = screen.getByText("Loading page 15").element();

  expect(getComputedStyle(label).color).toBe(colourOfClass("text-muted"));
});

const LARGEST_TEXT = "2";
const BARS = {
  none: { top: 24, foot: 72 },
  onLowWindow: { top: 118, foot: 142 },
  onTablet: { top: 104, foot: 100 },
} as const;
const PLACES = [
  ["small tablet held upright", { width: 600, height: 960 }, BARS.onTablet],
  ["small tablet on its side", { width: 960, height: 600 }, BARS.onTablet],
  ["tablet held upright", { width: 800, height: 1280 }, BARS.onTablet],
  ["tablet on its side", { width: 1280, height: 800 }, BARS.onTablet],
  ["phone on its side", { width: 800, height: 360 }, BARS.onLowWindow],
  ["phone held upright", PHONE, BARS.onLowWindow],
] as const;

async function showProblemBetween(
  size: typeof PHONE,
  bars: (typeof BARS)[keyof typeof BARS] | undefined,
  textScale: string,
  state: { failedPage?: number; slowPage?: number } = {
    failedPage: FAILED_PAGE,
  },
) {
  const root = document.documentElement.style;
  root.setProperty("--system-inset-top", "24px");
  root.setProperty("--system-inset-bottom", "24px");
  root.setProperty("--text-scale", textScale);
  takeBarsAway();
  const screen = await showProblem(state, "android", size);
  if (bars !== undefined) {
    const stops = [
      barOnScreen("top", bars.top, keepsToastsBelowTopBar),
      barOnScreen("foot", bars.foot, makesToastRoom),
    ];
    takeBarsAway = () => {
      for (const stop of stops) {
        stop();
      }
    };
  }
  await screen.rerender({ areBarsShown: bars !== undefined });
  return screen;
}

for (const [name, size, bars] of PLACES) {
  for (const [shown, textScale] of [
    [undefined, "1"],
    [undefined, LARGEST_TEXT],
    [bars, "1"],
    [bars, LARGEST_TEXT],
  ] as const) {
    test(`keeps a page that can't be shown inside a ${name}${shown === undefined ? "" : ", clear of the reader's bars,"} at ${textScale}x text`, async () => {
      const screen = await showProblemBetween(size, shown, textScale);
      const edges = shown ?? BARS.none;
      const words = screen.getByRole("status").element();

      for (const part of [
        words,
        screen.getByRole("button", { name: "Try again" }).element(),
        screen.getByRole("button", { name: "Next page" }).element(),
      ]) {
        const box = boxOf(part);
        expect(box.top).toBeGreaterThanOrEqual(edges.top);
        expect(box.bottom).toBeLessThanOrEqual(size.height - edges.foot);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(size.width);
      }
      expect(boxOf(words).height).toBeGreaterThanOrEqual(
        Number.parseFloat(
          getComputedStyle(screen.getByRole("heading").element()).lineHeight,
        ),
      );
      words.scrollTop = words.scrollHeight;
      expect(
        boxOf(screen.getByText(/^Page 15 may be damaged/).element()).bottom,
      ).toBeLessThanOrEqual(boxOf(words).bottom + 1);
    });
  }
}

for (const [name, size, bars] of PLACES) {
  test(`shows all of a slow page's words on a ${name} between the reader's bars at the largest text`, async () => {
    const screen = await showProblemBetween(size, bars, LARGEST_TEXT, {
      slowPage: FAILED_PAGE,
    });

    for (const part of [
      drawn(screen.container.querySelector("[data-slot=loading-indicator]")),
      screen.getByText("Loading page 15").element(),
    ]) {
      expect(boxOf(part).top).toBeGreaterThanOrEqual(bars.top);
      expect(boxOf(part).bottom).toBeLessThanOrEqual(size.height - bars.foot);
    }
  });
}

test("keeps a page that can't be shown in the middle of a tablet when the bars come", async () => {
  const size = { width: 1280, height: 800 };
  const placeOf = async (bars: typeof BARS.onTablet | undefined) => {
    const screen = await showProblemBetween(size, bars, "1");
    return boxOf(screen.getByRole("heading").element()).top;
  };
  const before = await placeOf(undefined);

  expect(await placeOf(BARS.onTablet)).toBe(before);
});

for (const [name, size, bars] of PLACES) {
  for (const textScale of ["1", LARGEST_TEXT]) {
    test(`has its place back once the bars go from over a page that can't be shown on a ${name} at ${textScale}x text`, async () => {
      const screen = await showProblemBetween(size, undefined, textScale);
      const button = screen.getByRole("button", { name: "Try again" });
      const placeWithoutBars = boxOf(button.element()).top;
      const withBars = await showProblemBetween(size, bars, textScale);

      takeBarsAway();
      await withBars.rerender({ areBarsShown: false });

      expect(
        boxOf(withBars.getByRole("button", { name: "Try again" }).element())
          .top,
      ).toBe(placeWithoutBars);
    });
  }
}

const LOOKS = [
  { appTheme: "light", controls: "dark" },
  { appTheme: "light", controls: "matchApp" },
  { appTheme: "dark", controls: "dark" },
  { appTheme: "dark", controls: "matchApp" },
] as const;
const TEXT_CONTRAST = 4.5;
const OUTLINE_CONTRAST = 3;

type Look = (typeof LOOKS)[number];

async function showOnThePage(
  state: { failedPage?: number; slowPage?: number },
  look: Look,
  background: ReaderBackground = "black",
) {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = look.appTheme;
  await page.viewport(PHONE.width, PHONE.height);
  const reader = document.createElement("main");
  if (look.controls === "dark") {
    reader.dataset.theme = "dark";
  }
  reader.className = `text-on-reader ${READER_GROUNDS[background]}`;
  document.body.append(reader);
  return render(PageProblem, {
    target: reader,
    props: {
      failedPage: state.failedPage,
      retryingPage: undefined,
      slowPage: state.slowPage,
      isLate: false,
      surface: background,
      bookTitle: "Volume 3",
      onTryAgain: () => undefined,
      onNextPage: () => undefined,
      onFocusLeft: () => undefined,
    },
  });
}

function contrastOnThePage(colour: string): number {
  const reader = document.querySelector("main");
  if (reader === null) {
    throw new Error("the page problem drew outside the reader");
  }
  return contrastOverLayers(
    colour,
    [],
    getComputedStyle(reader).backgroundColor,
  );
}

for (const [look, background] of LOOKS.flatMap((look) =>
  READER_BACKGROUNDS.map((background) => [look, background] as const),
)) {
  test(`keeps a page that can't be shown readable on the ${background} reader background with the app ${look.appTheme} and the controls ${look.controls}`, async () => {
    const screen = await showOnThePage(
      { failedPage: FAILED_PAGE },
      look,
      background,
    );

    const title = screen.getByRole("heading").element();
    const words = screen.getByText(/^Page 15 may be damaged/).element();
    const tryAgain = screen
      .getByRole("button", { name: "Try again" })
      .element();
    const icon = drawn(
      screen.container.querySelector("[data-slot=empty-media] [data-icon]"),
    );

    for (const part of [title, words, tryAgain]) {
      expect(
        contrastOnThePage(getComputedStyle(part).color),
      ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
    expect(
      contrastOnThePage(getComputedStyle(tryAgain).borderTopColor),
    ).toBeGreaterThanOrEqual(OUTLINE_CONTRAST);
    expect(
      contrastOnThePage(getComputedStyle(icon).color),
    ).toBeGreaterThanOrEqual(OUTLINE_CONTRAST);
  });

  test(`keeps a slow page's words readable on the ${background} reader background with the app ${look.appTheme} and the controls ${look.controls}`, async () => {
    const screen = await showOnThePage(
      { slowPage: FAILED_PAGE },
      look,
      background,
    );

    const label = screen.getByText("Loading page 15").element();
    const indicator = drawn(
      screen.container.querySelector("[data-slot=loading-indicator]"),
    );

    expect(
      contrastOnThePage(getComputedStyle(label).color),
    ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(
      contrastOnThePage(getComputedStyle(indicator).color),
    ).toBeGreaterThanOrEqual(OUTLINE_CONTRAST);
  });
}

for (const [look, background] of LOOKS.flatMap((look) =>
  READER_BACKGROUNDS.map((background) => [look, background] as const),
)) {
  test(`keeps a slow page readable on its page cell on the ${background} reader background with the app ${look.appTheme} and the controls ${look.controls}`, async () => {
    document.body.replaceChildren();
    followCorePlatform("android");
    document.documentElement.dataset.theme = look.appTheme;
    await page.viewport(PHONE.width, PHONE.height);
    const reader = document.createElement("main");
    if (look.controls === "dark") {
      reader.dataset.theme = "dark";
    }
    const cell = PAGE_CELLS[background];
    reader.className = `text-on-reader ${cell.ground}`;
    document.body.append(reader);
    const screen = await render(PageLoading, {
      target: reader,
      props: { label: "Loading page 15", surface: cell.surface },
    });

    const label = screen.getByText("Loading page 15").element();
    const indicator = drawn(
      screen.container.querySelector("[data-slot=loading-indicator]"),
    );

    expect(
      contrastOnThePage(getComputedStyle(label).color),
    ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(
      contrastOnThePage(getComputedStyle(indicator).color),
    ).toBeGreaterThanOrEqual(OUTLINE_CONTRAST);
  });
}

test("draws a page that can't be shown in the board's dark colours whatever the app's theme", async () => {
  const screen = await showOnThePage(
    { failedPage: FAILED_PAGE },
    { appTheme: "light", controls: "matchApp" },
  );

  const title = screen.getByRole("heading").element();
  const words = screen.getByText(/^Page 15 may be damaged/).element();

  expect([
    getComputedStyle(title).color,
    getComputedStyle(words).color,
  ]).toEqual(["rgb(222, 232, 223)", "rgb(164, 174, 165)"]);
});

async function showLoading(platform: Platform, size = PHONE) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  const cell = document.createElement("div");
  cell.className = "flex flex-col items-center gap-sm";
  document.body.append(cell);
  return render(PageLoading, {
    target: cell,
    props: { label: "Loading page 15", surface: "pageCell" },
  });
}

function gapUnder(container: Element, slot: string): number {
  const drawing = container.querySelector(`[data-slot=${slot}]`);
  const label = [...container.querySelectorAll("p")].find(
    (paragraph) => paragraph.textContent === "Loading page 15",
  );
  return boxOf(label).top - boxOf(drawing).bottom;
}

test("draws a slow page as Material's 48px loading indicator on an Android phone, wherever it shows", async () => {
  const screen = await showLoading("android");

  expect(
    sizeOf(screen.container.querySelector("[data-slot=loading-indicator]")),
  ).toEqual([48, 48]);
  expect(screen.container.querySelector("[data-slot=spinner]")).toBeNull();
});

test("sets a loading page's words 16px under its loading indicator on an Android phone, wherever it shows", async () => {
  const screen = await showLoading("android");

  expect(gapUnder(screen.container, "loading-indicator")).toBe(16);
});

test("draws a slow page as the system's 35px activity indicator 12px over its words on an iPhone", async () => {
  const screen = await showLoading("ios");

  expect(
    sizeOf(screen.container.querySelector("[data-slot=activity-indicator]")),
  ).toEqual([35, 35]);
  expect(gapUnder(screen.container, "activity-indicator")).toBe(12);
  expect(screen.container.querySelector("[data-slot=spinner]")).toBeNull();
});

for (const [name, platform, size] of [
  ["a Windows window", "windows", TABLET],
  ["a Mac window", "macos", TABLET],
  ["a Linux window", "linux", TABLET],
] as const) {
  test(`keeps a slow page's 20px spinner on ${name}`, async () => {
    const screen = await showLoading(platform, size);

    expect(
      sizeOf(screen.container.querySelector("[data-slot=spinner]")),
    ).toEqual([20, 20]);
    expect(
      screen.container.querySelector("[data-slot=loading-indicator]"),
    ).toBeNull();
  });
}

async function showRetry(
  onFocusLeft: () => void,
  platform: Platform = "android",
  size = PHONE,
) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  return render(PageProblem, {
    failedPage: FAILED_PAGE,
    retryingPage: undefined,
    slowPage: undefined,
    isLate: false,
    surface: "black",
    bookTitle: "Volume 3",
    onTryAgain: () => undefined,
    onNextPage: () => undefined,
    onFocusLeft,
  });
}

test("says the page is loading again and keeps Try again, busy, while it asks", async () => {
  const screen = await showRetry(() => undefined);
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();

  await screen.rerender({ failedPage: undefined, retryingPage: FAILED_PAGE });

  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("Loading page 15");
  expect(screen.getByRole("button", { name: "Try again" }).element()).toBe(
    tryAgain,
  );
  expect(tryAgain.getAttribute("aria-disabled")).toBe("true");
});

test("hands focus on once the page it asked for again arrives", async () => {
  let handedOn = 0;
  const screen = await showRetry(() => {
    handedOn += 1;
  });
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();
  if (tryAgain instanceof HTMLElement) {
    tryAgain.focus();
  }
  await screen.rerender({ failedPage: undefined, retryingPage: FAILED_PAGE });

  await screen.rerender({ retryingPage: undefined });

  expect(handedOn).toBe(1);
});

test("leaves focus alone when its actions go while focus is elsewhere", async () => {
  let handedOn = 0;
  const screen = await showRetry(() => {
    handedOn += 1;
  });

  await screen.rerender({ failedPage: undefined });

  expect(handedOn).toBe(0);
});

function settled(element: Element): CSSStyleDeclaration {
  for (const animation of element.getAnimations()) {
    animation.finish();
  }
  return getComputedStyle(element);
}

function disabledOutlineButton(): readonly string[] {
  const button = document.createElement("button");
  button.disabled = true;
  button.className = variantClasses("outline", "regular", false, "android");
  document.body.append(button);
  const style = getComputedStyle(button);
  const drawn = [style.color, style.boxShadow];
  button.remove();
  return drawn;
}

test("draws Try again in the outlined button's disabled look while it asks again, and keeps it focusable", async () => {
  const screen = await showRetry(() => undefined);
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();

  await screen.rerender({ failedPage: undefined, retryingPage: FAILED_PAGE });
  if (tryAgain instanceof HTMLElement) {
    tryAgain.focus();
  }
  const style = settled(tryAgain);

  expect([style.color, style.boxShadow]).toEqual(disabledOutlineButton());
  expect(document.activeElement).toBe(tryAgain);
});

test("draws Try again in the disabled label colour on a Mac window while it asks again", async () => {
  const screen = await showRetry(() => undefined, "macos", TABLET);
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();

  await screen.rerender({ failedPage: undefined, retryingPage: FAILED_PAGE });

  expect(settled(tryAgain).color).toBe(
    colourOfClass("text-native-on-button-disabled"),
  );
});

test("draws Try again as before once the page fails again", async () => {
  const screen = await showRetry(() => undefined);
  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();
  const before = settled(tryAgain).color;

  await screen.rerender({ failedPage: undefined, retryingPage: FAILED_PAGE });
  await screen.rerender({ failedPage: FAILED_PAGE, retryingPage: undefined });

  expect(settled(tryAgain).color).toBe(before);
  expect(tryAgain.hasAttribute("aria-disabled")).toBe(false);
});
