import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { flushSync } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { commands, DEFAULT_LIBRARY_VIEW } from "#lib/ipc/bindings.ts";
import { Selection } from "#lib/page/selection.svelte.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

import { NEW_LIBRARY_LISTING } from "./library-listing";
import SelectingCoversHarness from "./SelectingCoversHarness.svelte";

const HOVER = "(hover: hover)";
const LONG_PRESS_MS = 500;
const LONG_TITLE = Array.from({ length: 40 }, () => "Sample").join(" ");

/** Stands in for a mouse that comes and goes, starting without one. */
function fakeMouse(): (isThere: boolean) => void {
  const real = window.matchMedia.bind(window);
  const queries = new Set<EventTarget>();
  let hovers = false;
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    if (query !== HOVER) {
      return real(query);
    }
    const asked = new EventTarget();
    queries.add(asked);
    return Object.defineProperties(asked, {
      matches: { get: () => hovers },
      media: { value: query },
    }) as MediaQueryList;
  });
  return (isThere) => {
    hovers = isThere;
    for (const query of queries) {
      query.dispatchEvent(new Event("change"));
    }
    flushSync();
  };
}

async function showLongTitle() {
  mockIPC(() => ({
    series: [
      {
        id: "0190a3e4-0000-8000-8000-0000000000a1",
        title: LONG_TITLE,
        bookCount: 3,
        unreadCount: 3,
        isConnected: true,
        cover: null,
      },
    ],
    next: null,
  }));
  const listed = await commands.librarySeries(null, NEW_LIBRARY_LISTING);
  if (listed.status === "error") {
    throw new Error("the backend listed no series");
  }
  const selection = new Selection<SeriesId>();
  const setMouse = fakeMouse();
  const screen = await render(SelectingCoversHarness, {
    selection,
    series: listed.data.series,
    isComplete: true,
    coverUrl: (path: string) => path,
    view: DEFAULT_LIBRARY_VIEW,
    usesStandIns: false,
  });
  const link = screen.getByRole("link");
  await expect.element(link).toBeVisible();
  return { selection, setMouse, link };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clearMocks();
});

test("keeps the focus on a series as a mouse comes and goes", async () => {
  const { setMouse, link } = await showLongTitle();
  const focused = link.element() as HTMLElement;
  focused.focus();

  setMouse(true);
  const withMouse = document.activeElement;
  setMouse(false);

  expect(withMouse).toBe(focused);
  expect(document.activeElement).toBe(focused);
});

test("still picks a series held down while a mouse arrives", async () => {
  const { selection, setMouse, link } = await showLongTitle();
  vi.useFakeTimers();

  link.element().dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerType: "touch",
      bubbles: true,
      cancelable: true,
    }),
  );
  setMouse(true);
  vi.advanceTimersByTime(LONG_PRESS_MS);

  expect(selection.count).toBe(1);
});

test("gives a cut-off title whole under a mouse that arrived later", async () => {
  const { setMouse, link } = await showLongTitle();
  setMouse(true);

  await userEvent.hover(link);

  await expect
    .poll(() => document.querySelector("[data-tooltip-content]")?.textContent)
    .toContain(LONG_TITLE);
});
