import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import PageLoading from "./PageLoading.svelte";
import PageProblem from "./PageProblem.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };
const FAILED_PAGE = 14;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function showProblem(
  { failedPage, slowPage }: { failedPage?: number; slowPage?: number },
  platform: Platform = "android",
  size = PHONE,
) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
  return render(PageProblem, {
    failedPage,
    slowPage,
    bookTitle: "Volume 3",
    onTryAgain: () => undefined,
    onNextPage: () => undefined,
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

test("keeps a page that can't be shown as it was on an Android tablet", async () => {
  const screen = await showProblem(
    { failedPage: FAILED_PAGE },
    "android",
    TABLET,
  );

  const tryAgain = screen.getByRole("button", { name: "Try again" }).element();

  expect(tryAgain.querySelector("svg")).not.toBeNull();
  expect(tryAgain.querySelector("[data-icon]")).toBeNull();
});

test("keeps a page that can't be shown as it was on an iPhone", async () => {
  const screen = await showProblem({ failedPage: FAILED_PAGE }, "ios");

  const title = screen.getByRole("heading").element();

  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(
    screen.container.querySelector("[data-slot=empty-media] svg"),
  ).not.toBeNull();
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
) {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = look.appTheme;
  await page.viewport(PHONE.width, PHONE.height);
  const reader = document.createElement("main");
  if (look.controls === "dark") {
    reader.dataset.theme = "dark";
  }
  reader.className = "text-on-reader";
  document.body.append(reader);
  return render(PageProblem, {
    target: reader,
    props: {
      failedPage: state.failedPage,
      slowPage: state.slowPage,
      bookTitle: "Volume 3",
      onTryAgain: () => undefined,
      onNextPage: () => undefined,
    },
  });
}

function channelsOver(ground: string, colour: string): readonly number[] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("the browser drew no canvas");
  }
  for (const layer of [ground, colour]) {
    context.fillStyle = layer;
    context.fillRect(0, 0, 1, 1);
  }
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

function luminanceOf(channels: readonly number[]): number {
  const [red = 0, green = 0, blue = 0] = channels.map((channel) => {
    const share = channel / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastOnThePage(colour: string): number {
  const ground = resolvedColour("--reader-page", "backgroundColor");
  const page = luminanceOf(channelsOver(ground, ground));
  const ink = luminanceOf(channelsOver(ground, colour));
  return (Math.max(page, ink) + 0.05) / (Math.min(page, ink) + 0.05);
}

for (const look of LOOKS) {
  test(`keeps a page that can't be shown readable on the page with the app ${look.appTheme} and the controls ${look.controls}`, async () => {
    const screen = await showOnThePage({ failedPage: FAILED_PAGE }, look);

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

  test(`keeps a slow page's words readable on the page with the app ${look.appTheme} and the controls ${look.controls}`, async () => {
    const screen = await showOnThePage({ slowPage: FAILED_PAGE }, look);

    const label = screen.getByText("Loading page 15").element();

    expect(
      contrastOnThePage(getComputedStyle(label).color),
    ).toBeGreaterThanOrEqual(TEXT_CONTRAST);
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

async function showLoading(platform: Platform) {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "dark";
  await page.viewport(PHONE.width, PHONE.height);
  const cell = document.createElement("div");
  cell.className = "flex flex-col items-center gap-sm";
  document.body.append(cell);
  return render(PageLoading, {
    target: cell,
    props: { label: "Loading page 15" },
  });
}

function gapUnderSpinner(container: Element): number {
  const spinner = container.querySelector("[data-slot=spinner]");
  const label = [...container.querySelectorAll("p")].find(
    (paragraph) => paragraph.textContent === "Loading page 15",
  );
  return boxOf(label).top - boxOf(spinner).bottom;
}

test("sets a loading page's words 16px under its spinner on an Android phone, wherever it shows", async () => {
  const screen = await showLoading("android");

  expect(gapUnderSpinner(screen.container)).toBe(16);
});

test("keeps a loading page's words 8px under its spinner on an iPhone", async () => {
  const screen = await showLoading("ios");

  expect(gapUnderSpinner(screen.container)).toBe(8);
});
