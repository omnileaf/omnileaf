import { type ComponentProps, createRawSnippet } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BookPage } from "#lib/ipc/bindings.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode.ts";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import { PAGES_LOADING_AT_ONCE } from "./page-requests";
import StripStack from "./StripStack.svelte";

const PAGE_COUNT = 8;
const PAGE_JUMPED_TO = 6;
const BETWEEN_PIXELS_PX = 0.4;
const PAGES_KEPT_AT_THE_START = 4;
const NOTHING = createRawSnippet(() => ({ render: () => "<span></span>" }));

const StripWithAppContext = WithAppContext<ComponentProps<typeof StripStack>>;

function pageAt(index: number): BookPage {
  return {
    path: `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="2400"><title>${String(index)}</title></svg>`,
    )}` as BookPage["path"],
    thumbnail: "thumbnails/0" as BookPage["thumbnail"],
    size: { width: 800, height: 2400 },
  };
}

function pageImages(): HTMLImageElement[] {
  return [...document.querySelectorAll<HTMLImageElement>("[data-strip] img")];
}

function pagesAsked(): number[] {
  return pageImages().flatMap((image, index) =>
    image.hasAttribute("src") ? [index] : [],
  );
}

/** Scrolls as a phone does whose pixels don't line up with whole CSS pixels, a little short of where it was sent. */
function scrollsBetweenPixels(): void {
  const scrollTop = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "scrollTop",
  );
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (
    this: Element,
  ) {
    return Math.max(0, Number(scrollTop?.get?.call(this)) - BETWEEN_PIXELS_PX);
  });
}

function stripProps(): ComponentProps<typeof StripStack> {
  return {
    pages: Array.from({ length: PAGE_COUNT }, (_, index) => pageAt(index)),
    crop: "whole",
    shown: 0,
    isBlank: false,
    marks: [],
    overlay: NOTHING,
    isSliderHeld: false,
    startAt: undefined,
    onShown: () => {},
    onShownReady: () => {},
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
});

test("asks again a few pages at a time once blank pages are turned off", async () => {
  Reflect.set(window, "__TAURI_INTERNALS__", { convertFileSrc: () => "" });
  const props = stripProps();
  const screen = await render(StripWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: StripStack,
    pageProps: props,
  });
  await expect
    .poll(
      () =>
        pageImages().filter((image) => image.naturalWidth > 0).length >=
        PAGES_KEPT_AT_THE_START,
    )
    .toBe(true);

  await screen.rerender({ pageProps: { ...props, isBlank: true } });
  await screen.rerender({ pageProps: { ...props, isBlank: false } });

  expect(pagesAsked().length).toBeLessThanOrEqual(PAGES_LOADING_AT_ONCE);
});

test("asks for the page jumped to alone, not the one that ends where it begins, until it can be drawn", async () => {
  Reflect.set(window, "__TAURI_INTERNALS__", { convertFileSrc: () => "" });
  scrollsBetweenPixels();
  const props = stripProps();
  const screen = await render(StripWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: StripStack,
    pageProps: props,
  });
  await expect.poll(() => pagesAsked().length).toBe(PAGES_KEPT_AT_THE_START);
  const askedBefore = pagesAsked();
  const drawn = Promise.withResolvers<undefined>();
  vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(drawn.promise);

  await screen.rerender({ pageProps: { ...props, shown: PAGE_JUMPED_TO } });
  await expect.poll(pagesAsked).toContain(PAGE_JUMPED_TO);
  await expect
    .poll(() => pageImages()[PAGE_JUMPED_TO]?.naturalWidth)
    .toBeGreaterThan(0);

  expect(pagesAsked()).toEqual([...askedBefore, PAGE_JUMPED_TO]);
  drawn.resolve(undefined);
  await expect.poll(pagesAsked).toContain(PAGE_JUMPED_TO - 1);
});
