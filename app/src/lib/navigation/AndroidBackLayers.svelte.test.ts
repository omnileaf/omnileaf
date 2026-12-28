import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import AndroidBackLayers from "./AndroidBackLayers.svelte";
import { AndroidBackPreview } from "./android-back-preview.svelte";
import { ANDROID_BACK_MOTION, type BackGestureAt } from "./back-preview";
import type { ScreenCopy } from "./previous-screens";

const SCRIM_SHOWN = "1";
const GONE = "opacity: 0;";
const COPY = { content: document.createElement("div"), scrollTop: 0 };
const LOOK = {
  isMotionReduced: () => false,
  areAnimationsRemoved: () => false,
  pageBehind: () => undefined,
  isCurrent: () => true,
};

function at(progress: number): BackGestureAt {
  return { progress, edge: "left", touchY: 0.5 };
}

function pageOnScreen(): HTMLElement {
  const page = document.createElement("main");
  page.style.inlineSize = "400px";
  page.style.blockSize = "800px";
  document.body.append(page);
  return page;
}

async function shownWith(preview: AndroidBackPreview): Promise<Element> {
  const screen = await render(AndroidBackLayers, { preview });
  return screen.container;
}

function stylesShownIn(layers: Element): () => string[] {
  const watcher = new MutationObserver(() => undefined);
  watcher.observe(layers, {
    subtree: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });
  return () =>
    watcher
      .takeRecords()
      .filter(({ target }) =>
        target instanceof Element
          ? target.closest("[data-leaving-screen]") !== null
          : false,
      )
      .map(({ oldValue }) => oldValue ?? "");
}

function scrimOf(layers: Element): HTMLElement | null {
  return layers.querySelector("[data-previous-screen] > div:last-child");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test.each([
  ["light", "rgba(0, 0, 0, 0.32)"],
  ["dark", "rgba(0, 0, 0, 0.32)"],
] as const)(
  "dims the page behind with the designs' scrim in the %s theme",
  async (theme, scrim) => {
    document.documentElement.dataset.platform = "android";
    document.documentElement.dataset.theme = theme;
    const preview = new AndroidBackPreview(LOOK);
    const page = pageOnScreen();
    const layers = await shownWith(preview);

    preview.follow({ kind: "started", at: at(0) }, page);
    preview.follow({ kind: "moved", at: at(0.5) }, page);
    flushSync();

    const shown = scrimOf(layers);
    expect([
      shown === null ? "" : getComputedStyle(shown).backgroundColor,
      shown?.style.opacity,
    ]).toEqual([scrim, "1"]);
    page.remove();
  },
);

test("holds the scrim however far the gesture moves", async () => {
  const preview = new AndroidBackPreview(LOOK);
  const page = pageOnScreen();
  const layers = await shownWith(preview);
  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(0.1) }, page);
  flushSync();
  const early = scrimOf(layers)?.style.opacity;

  preview.follow({ kind: "moved", at: at(0.9) }, page);
  flushSync();

  expect([early, scrimOf(layers)?.style.opacity]).toEqual([
    SCRIM_SHOWN,
    SCRIM_SHOWN,
  ]);
  page.remove();
});

test("holds the scrim while the page springs back after a cancelled gesture", async () => {
  const preview = new AndroidBackPreview(LOOK);
  const page = pageOnScreen();
  const layers = await shownWith(preview);
  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(0.6) }, page);

  preview.follow({ kind: "ended" }, page);
  flushSync();

  expect(preview.phase).toBe("cancelling");
  expect(scrimOf(layers)?.style.opacity).toBe(SCRIM_SHOWN);
  page.remove();
});

test("shows the page behind still and at full size however far the gesture moves", async () => {
  const preview = new AndroidBackPreview(LOOK);
  const page = pageOnScreen();
  const layers = await shownWith(preview);
  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(1) }, page);
  flushSync();

  const shown = layers.querySelector<HTMLElement>("[data-screen-copy]");
  expect(shown).not.toBeNull();
  if (shown !== null) {
    const { transform, borderTopLeftRadius } = getComputedStyle(shown);
    const { left, top, width, height } = shown.getBoundingClientRect();
    expect([transform, borderTopLeftRadius]).toEqual(["none", "0px"]);
    expect({ left, top, width, height }).toEqual({
      left: preview.area?.left,
      top: preview.area?.top,
      width: preview.area?.width,
      height: preview.area?.height,
    });
  }
  page.remove();
});

test("lets the page leave from what was on the glass, its corners and its shadow with it", async () => {
  document.documentElement.dataset.platform = "android";
  const preview = new AndroidBackPreview(LOOK);
  const page = pageOnScreen();
  const layers = await shownWith(preview);
  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(0.1) }, page);
  const onTheGlass = document.createElement("div");
  onTheGlass.style.transform = preview.mainTransform ?? "";
  onTheGlass.style.borderRadius = `${String(preview.cornerPx)}px`;

  preview.navigationGoesAhead(COPY);
  flushSync();

  const leaving = layers.querySelector<HTMLElement>(
    "[data-leaving-screen] > div:last-child",
  );
  expect({
    transform: leaving?.style.transform,
    corner: leaving?.style.borderRadius,
  }).toEqual({
    transform: onTheGlass.style.transform,
    corner: onTheGlass.style.borderRadius,
  });
  expect(
    leaving === null ? "none" : getComputedStyle(leaving).boxShadow,
  ).toContain("rgba(0, 0, 0, 0.15) 0px 4px 8px 3px");
  page.remove();
});

test("shows each leave at its start before it plays", async () => {
  const preview = new AndroidBackPreview(LOOK);
  const page = pageOnScreen();
  const layers = await shownWith(preview);
  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(0.6) }, page);
  preview.navigationGoesAhead(COPY);
  preview.navigationArrived();
  flushSync();
  vi.advanceTimersToNextFrame();
  vi.advanceTimersByTime(ANDROID_BACK_MOTION.commitMs);
  flushSync();
  const shownStyles = stylesShownIn(layers);

  preview.follow({ kind: "started", at: at(0) }, page);
  preview.follow({ kind: "moved", at: at(0.6) }, page);
  preview.navigationGoesAhead(COPY);
  flushSync();

  expect(shownStyles().filter((style) => style.includes(GONE))).toEqual([]);
  page.remove();
});

function framedCopy(): ScreenCopy {
  const navigation = document.createElement("nav");
  navigation.textContent = "Tabs";
  return {
    content: document.createElement("div"),
    scrollTop: 0,
    frame: { className: "flex flex-col-reverse", navigation },
  };
}

test.each([
  { name: "a page without the app's frame", coversFrame: true, tabs: 1 },
  { name: "a page inside the app's frame", coversFrame: false, tabs: 0 },
])("draws the frame's navigation $tabs times behind $name", async (look) => {
  const copy = framedCopy();
  const preview = new AndroidBackPreview({ ...LOOK, pageBehind: () => copy });
  const { container } = await render(AndroidBackLayers, {
    preview,
    coversFrame: look.coversFrame,
  });

  preview.follow({ kind: "started", at: at(0) }, pageOnScreen());
  preview.follow({ kind: "moved", at: at(0.5) }, pageOnScreen());
  flushSync();

  expect(container.querySelectorAll("nav")).toHaveLength(look.tabs);
  expect(container.querySelector("[data-screen-copy]")).not.toBeNull();
});
