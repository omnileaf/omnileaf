import { type ComponentProps, createRawSnippet, flushSync } from "svelte";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BookPage, Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import {
  opaqueChannels,
  ratioOf,
} from "../../../tests/components/contrast-ratio";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import PageStack from "./PageStack.svelte";
import type { ReaderBackground } from "./reader-settings.svelte.ts";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };
const NOTHING = createRawSnippet(() => ({ render: () => "<span></span>" }));
const PAGE: BookPage = {
  path: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="15"/>',
  )}` as BookPage["path"],
  thumbnail: "thumbnails/0" as BookPage["thumbnail"],
  size: { width: 1000, height: 1500 },
};
const UNREADABLE_PAGE: BookPage = {
  ...PAGE,
  path: "data:image/svg+xml,unreadable" as BookPage["path"],
};
const CLOSE_TO_ITS_GROUND = 1.2;

afterEach(() => {
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  delete document.documentElement.dataset.platform;
});

async function showPageOn(
  background: ReaderBackground,
  platform: Platform = "android",
  size = PHONE,
  shownPage = PAGE,
) {
  Reflect.set(window, "__TAURI_INTERNALS__", { convertFileSrc: () => "" });
  followCorePlatform(platform);
  await page.viewport(size.width, size.height);
  const props: ComponentProps<typeof PageStack> = {
    pages: [shownPage],
    crop: "whole",
    shown: 0,
    spreads: [[0]],
    stripAt: 0,
    edges: [],
    fit: "screen",
    zoom: 1,
    isReversed: false,
    overlay: NOTHING,
    background,
    pageLight: undefined,
    bookTitle: "Sample Series 01",
    isBlank: false,
    slide: 0,
    isSettling: false,
    settle: "curve",
    startAt: undefined,
    showsLoadingAtOnce: false,
    isSliderHeld: false,
    onNextPage: () => {},
    onFocusLeft: () => {},
    onShownReady: () => {},
    onSettled: () => {},
  };
  return render(PageStack, props);
}

function pageCell(): HTMLElement {
  const cell = document.querySelector('img[alt="Page 1"]')?.parentElement;
  if (cell === null || cell === undefined) {
    throw new Error("the page has no cell");
  }
  return cell;
}

function cellColour(): string {
  return getComputedStyle(pageCell()).backgroundColor;
}

function contrastWithTheWhiteGround(): number {
  return ratioOf(
    opaqueChannels([cellColour()]),
    opaqueChannels([resolvedColour("--reader-white", "backgroundColor")]),
  );
}

for (const background of ["black", "grey"] as const) {
  test(`keeps a page's dark cell on the ${background} background on an Android phone`, async () => {
    await showPageOn(background);

    expect(cellColour()).toBe(
      resolvedColour("--reader-page", "backgroundColor"),
    );
  });
}

test("draws a page's cell light on the white background on an Android phone", async () => {
  await showPageOn("white");

  expect(contrastWithTheWhiteGround()).toBeLessThan(CLOSE_TO_ITS_GROUND);
});

test("changes a page's cell with the background, never drawing the old colour", async () => {
  const screen = await showPageOn("black");
  const cell = pageCell();

  await screen.rerender({ background: "white" });
  flushSync();

  expect(getComputedStyle(cell).transitionDuration).toBe("0s");
  expect(contrastWithTheWhiteGround()).toBeLessThan(CLOSE_TO_ITS_GROUND);
});

for (const [name, platform, size] of [
  ["an iPhone", "ios", PHONE],
  ["an Android tablet", "android", TABLET],
  ["a Mac window", "macos", TABLET],
] as const) {
  test(`still draws a dark cell on the white background on ${name}, a difference from the designs held for now`, async () => {
    await showPageOn("white", platform, size);

    expect(cellColour()).toBe(
      resolvedColour("--reader-page", "backgroundColor"),
    );
  });
}

function framesWithFocusOnTheBody(): () => number {
  let frames = 0;
  let isWatching = true;
  const watch = (): void => {
    if (document.activeElement === document.body) {
      frames += 1;
    }
    if (isWatching) {
      requestAnimationFrame(watch);
    }
  };
  requestAnimationFrame(watch);
  return () => {
    isWatching = false;
    return frames;
  };
}

test("keeps focus on Try again after a retry that fails again, and never on the body between", async () => {
  await showPageOn("black", "android", PHONE, UNREADABLE_PAGE);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect.element(tryAgain).toBeVisible();
  const button = tryAgain.element();
  if (!(button instanceof HTMLElement)) {
    throw new Error("Try again is not a button");
  }
  button.focus();
  const blurs: (EventTarget | null)[] = [];
  button.addEventListener("blur", (event) => {
    blurs.push(event.relatedTarget);
  });
  const stopWatching = framesWithFocusOnTheBody();

  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() =>
      document.querySelector('img[alt="Page 1"]')?.getAttribute("src"),
    )
    .toMatch(/retry=2$/u);
  await expect.element(page.getByText(/^Page 1 may be damaged/u)).toBeVisible();

  expect(document.activeElement).toBe(button);
  expect(blurs).toEqual([]);
  expect(stopWatching()).toBe(0);
});
