import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "vitest-browser-svelte";

import "../../app.css";

import type {
  Platform,
  SeriesCreator,
  SeriesDetailSources,
  SeriesOverview,
} from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesDetailsList from "./SeriesDetailsList.svelte";

const AUTHOR: SeriesCreator = {
  name: "Author A",
  roles: ["writer", "penciller"],
  seriesCount: 1,
};
const FROM_FILES: SeriesDetailSources = {
  title: "folderName",
  year: "files",
  creators: "files",
  format: "files",
};
const OVERVIEW: SeriesOverview = {
  id: "0190a3e4-0000-8000-8000-0000000000a4" as SeriesOverview["id"],
  localNumber: 4,
  title: "Sample Series 04",
  year: 2008,
  bookCount: 8,
  readCount: 2,
  bookmarkCount: 0,
  connection: { kind: "connected" },
  cover: null,
  folder: null,
  folderPath: [],
  upNext: null,
  format: "Manga",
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
const LINE_HEIGHT = 20;

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.platform;
});

async function showDetails(platform: Platform): Promise<void> {
  await page.viewport(1280, 800);
  followCorePlatform(platform);
  const side = document.createElement("div");
  side.style.inlineSize = "248px";
  document.body.append(side);
  await render(SeriesDetailsList, {
    target: side,
    props: {
      overview: OVERVIEW,
      creators: [AUTHOR],
      usesStandIns: true,
      sources: FROM_FILES,
      hasOrderLineAbove: false,
    },
  });
}

function terms(): string[] {
  return page
    .getByRole("term")
    .elements()
    .map((term) => term.textContent.trim());
}

test("gives each fact one line on Linux and names one person's words once", async () => {
  await showDetails("linux");

  expect(terms()).toEqual(["Title", "Story and art", "Year", "Format"]);
  for (const fact of page.getByRole("definition").elements()) {
    expect(fact.getBoundingClientRect().height).toBeLessThanOrEqual(
      LINE_HEIGHT + 1,
    );
  }
});

test("still says where a fact came from on Linux, over it and to a screen reader", async () => {
  await showDetails("linux");

  await expect
    .element(page.getByRole("definition").first())
    .toHaveTextContent("Sample Series 04 From the folder name");
  await page.getByText("2008").hover();

  await expect
    .element(page.getByText("From the files (ComicInfo.xml)").last())
    .toBeVisible();
});

test("keeps the source under each fact on macOS", async () => {
  await showDetails("macos");

  expect(terms()).toEqual(["Title", "Story", "Art", "Year", "Format"]);
  expect(
    page.getByRole("definition").first().element().getBoundingClientRect()
      .height,
  ).toBeGreaterThan(LINE_HEIGHT + 1);
});
