import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { ChapterHit, Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import ChapterTitleResults from "./ChapterTitleResults.svelte";

const AWAY: ChapterHit = {
  series: "0190a3e4-0000-8000-8000-0000000000b2" as ChapterHit["series"],
  seriesNumber: 178,
  seriesTitle: "Sample Series 02",
  book: "0190a3e4-0000-8001-8000-0000000000b2" as ChapterHit["book"],
  position: 4,
  title: "Salt and Harbour Lights",
  matchedIn: "fileName",
  volume: null,
  file: { kind: "notConnected" },
  cover: null,
  isAdult: false,
};

const THERE: ChapterHit = {
  ...AWAY,
  series: "0190a3e4-0000-8000-8000-0000000000b4" as ChapterHit["series"],
  seriesTitle: "Sample Series 04",
  book: "0190a3e4-0000-8001-8000-0000000000b4" as ChapterHit["book"],
  title: "The Harbour Gate at Night",
  file: { kind: "present" },
};

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

async function renderHits(
  platform: Platform,
  handlers: {
    onNotConnected?: (hit: ChapterHit) => void;
    onFind?: (hit: ChapterHit) => void;
    hits?: readonly ChapterHit[];
  } = {},
  width = 390,
) {
  await page.viewport(width, 800);
  followCorePlatform(platform);
  return render(ChapterTitleResults, {
    hits: handlers.hits ?? [THERE, AWAY],
    count: { value: (handlers.hits ?? [THERE, AWAY]).length, isAtLeast: false },
    isComplete: true,
    hasFailed: false,
    onShowAll: () => undefined,
    onNotConnected: handlers.onNotConnected ?? (() => undefined),
    onFind: handlers.onFind ?? (() => undefined),
    words: "harbour",
    coverUrl: () => "",
    usesStandIns: false,
    adultTreatment: "show",
  });
}

test("keeps a chapter that isn't connected from opening and tags it on an Android phone", async () => {
  const touched: string[] = [];
  const screen = await renderHits("android", {
    onNotConnected: ({ title }) => touched.push(title),
  });

  const away = screen.getByRole("button", { name: /Salt and Harbour Lights/ });
  await away.click();

  await expect.element(away.getByText("Not connected")).toBeVisible();
  expect({
    links: screen.getByRole("link").elements().length,
    touched,
  }).toEqual({ links: 1, touched: ["Salt and Harbour Lights"] });
});

test("finds the folder of a chapter that isn't connected from its own button, named for its series", async () => {
  const found: string[] = [];
  const screen = await renderHits("android", {
    onFind: ({ title }) => found.push(title),
  });

  await screen
    .getByRole("button", { name: "Find the folder for Sample Series 02" })
    .click();

  expect(found).toEqual(["Salt and Harbour Lights"]);
});

test("keeps opening a chapter that isn't connected off an Android phone", async () => {
  const screen = await renderHits("macos");

  expect({
    links: screen.getByRole("link").elements().length,
    tags: screen.getByText("Not connected").elements().length,
  }).toEqual({ links: 2, tags: 0 });
});

test("leads an Android phone's chapter row with its series' cover, the words 16px after it", async () => {
  const screen = await renderHits("android");
  const row = screen.getByRole("link", { name: /The Harbour Gate at Night/ });
  const cover = row.element().querySelector("[data-slot='list-cover']");
  const title = row
    .getByText("Harbour", { exact: true })
    .element().parentElement;
  if (cover === null || title === null) {
    throw new Error("the row drew no cover or title");
  }
  const coverBox = cover.getBoundingClientRect();

  expect(coverBox.height).toBeCloseTo(56, 0);
  expect(title.getBoundingClientRect().left - coverBox.right).toBeCloseTo(
    16,
    0,
  );
});

test("sets the letters an Android phone's search matched in a chapter's title in medium weight, read out as the plain title", async () => {
  const screen = await renderHits("android");
  const row = screen.getByRole("link", { name: /The Harbour Gate at Night/ });
  const matched = row.getByText("Harbour", { exact: true }).element();
  const title = matched.parentElement;
  if (title === null) {
    throw new Error("the match has no title around it");
  }

  expect(getComputedStyle(matched).fontWeight).toBe("500");
  expect(getComputedStyle(title).fontWeight).toBe("400");
  expect(title.textContent).toBe("The Harbour Gate at Night");
  await expect
    .element(row)
    .toHaveAccessibleName("The Harbour Gate at Night Sample Series 04");
});

function linesOf(text: HTMLElement): number {
  return Math.round(
    text.getBoundingClientRect().height /
      Number.parseFloat(getComputedStyle(text).lineHeight),
  );
}

test.each([
  ["the phone's own font", null],
  ["CI's wider DejaVu Sans", '"DejaVu Sans"'],
])(
  "wraps a long chapter title that isn't connected onto a second line on an Android phone in %s, cutting nothing",
  async (_font, family) => {
    const screen = await renderHits("android", {
      hits: [
        {
          ...AWAY,
          title: "Chapter 4 · Salt and Harbour Lights of the Winter Sea",
        },
      ],
    });
    const row = screen.getByRole("button", { name: /Salt and Harbour Lights/ });
    if (family !== null) {
      row.element().setAttribute("style", `font-family: ${family}`);
    }
    const title = row
      .getByText("Harbour", { exact: true })
      .element().parentElement;
    if (title === null) {
      throw new Error("the row drew no title");
    }

    expect([
      linesOf(title),
      title.scrollHeight <= title.clientHeight,
      title.scrollWidth <= title.clientWidth,
    ]).toEqual([2, true, true]);
  },
);

test("stops the words of a chapter that isn't connected 40px before its Find the folder button on an Android phone", async () => {
  const screen = await renderHits("android");
  const row = screen.getByRole("button", { name: /Salt and Harbour Lights/ });
  const words = row.getByText("Harbour", { exact: true }).element()
    .parentElement?.parentElement;
  if (words === null || words === undefined) {
    throw new Error("the row drew no words");
  }
  const find = screen
    .getByRole("button", { name: "Find the folder for Sample Series 02" })
    .element()
    .getBoundingClientRect();

  expect(find.left - words.getBoundingClientRect().right).toBe(40);
});

test("keeps the matched word of a chapter that isn't connected in ink while the rest of its title greys, on an Android phone", async () => {
  document.documentElement.dataset.theme = "light";
  const screen = await renderHits("android");
  const row = screen.getByRole("button", { name: /Salt and Harbour Lights/ });
  const matched = row.getByText("Harbour", { exact: true }).element();
  const rest = row.getByText("Salt and", { exact: true }).element();

  expect([
    getComputedStyle(matched).color,
    getComputedStyle(rest).color,
  ]).toEqual(["rgb(44, 53, 46)", "rgb(88, 97, 90)"]);
});

test.each([
  ["on its side", 1280],
  ["held upright", 800],
] as const)(
  "lists chapter titles as the phone does on an Android tablet %s",
  async (_, width) => {
    const found: string[] = [];
    const screen = await renderHits(
      "android",
      { onFind: ({ title }) => found.push(title) },
      width,
    );

    const there = screen.getByRole("link", { name: /Harbour Gate at Night/ });
    const row = there.element().getBoundingClientRect();
    const cover = there
      .element()
      .querySelector('[data-slot="list-cover"]')
      ?.getBoundingClientRect();
    await screen
      .getByRole("button", { name: "Find the folder for Sample Series 02" })
      .click();

    expect(row.height).toBeCloseTo(72, 1);
    expect(cover?.height).toBeCloseTo(56, 1);
    expect((cover?.left ?? Number.NaN) - row.left).toBe(16);
    await expect.element(screen.getByText("Not connected")).toBeVisible();
    expect(found).toEqual(["Salt and Harbour Lights"]);
  },
);
