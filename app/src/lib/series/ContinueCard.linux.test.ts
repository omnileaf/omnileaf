import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { SeriesBook, SeriesOverview } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import ContinueCardHarness from "./ContinueCardHarness.svelte";

const DESKTOP = { width: 1280, height: 800 } as const;

const BOOK: SeriesBook = {
  id: "0190a3e4-0000-8000-8000-0000000000b1" as SeriesBook["id"],
  position: 3,
  title: "Volume 3",
  ownTitle: null,
  cover: null,
  addedAtMs: 0,
  reading: { state: "started", page: 14 },
  pageCount: 192,
  isBookmarked: false,
  isFirstPageBookmarked: false,
  isNew: false,
  file: { kind: "present" },
  kind: null,
  numbers: null,
  volume: null,
  section: "volumes",
};

const OVERVIEW: SeriesOverview = {
  id: "0190a3e4-0000-8000-8000-0000000000a1" as SeriesOverview["id"],
  localNumber: 161,
  title: "Sample Series 04",
  year: null,
  bookCount: 8,
  readCount: 2,
  bookmarkCount: 0,
  connection: { kind: "connected" },
  cover: null,
  folder: null,
  folderPath: [],
  upNext: BOOK,
  format: null,
  creators: [],
  summary: null,
  tags: [],
  related: [],
  secondsLeft: null,
  sections: [],
  volumesRead: null,
  missingVolumes: [],
  lastVolume: null,
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function boxOf(part: Element | null | undefined): DOMRect {
  if (part === null || part === undefined) {
    throw new Error("the card is missing a part");
  }
  return part.getBoundingClientRect();
}

test("sets Linux's card to the design's title, gaps and height", async () => {
  await page.viewport(DESKTOP.width, DESKTOP.height);
  followCorePlatform("linux");
  await render(ContinueCardHarness, { overview: OVERVIEW, isWide: true });

  const card = page.getByRole("region", { name: "Continue" }).element();
  const title = page.getByRole("heading", { name: "Continue" }).element();
  const words = boxOf(card.querySelector("[data-slot=card-description]"));
  const row = boxOf(card.querySelector("[data-slot=card-content]"));
  const { fontSize, lineHeight, fontWeight } = getComputedStyle(title);

  expect({ fontSize, lineHeight, fontWeight }).toEqual({
    fontSize: "21px",
    lineHeight: "21px",
    fontWeight: "600",
  });
  expect({
    aboveTitle: boxOf(title).top - boxOf(card).top,
    underTitle: words.top - boxOf(title).bottom,
    underWords: row.top - words.bottom,
    height: boxOf(card).height,
  }).toEqual({ aboveTitle: 24, underTitle: 6, underWords: 12, height: 143 });
});
