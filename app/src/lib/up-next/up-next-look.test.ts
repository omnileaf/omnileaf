import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";
import { overwriteGetLocale } from "#lib/paraglide/runtime.js";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import ReadingStats from "./ReadingStats.svelte";
import UpNextHarness from "./UpNextHarness.svelte";

const PHONE = { width: 390, height: 844 };
const SYSTEM_BARS_PX = 24;
const BACK_ARROW_SIZE = 24;
const BOARD = {
  back: { x: 8, y: 36, width: 40, height: 40 },
  blockGap: 24,
  cardInset: 20,
  buttonIcon: 20,
  rowStart: 16,
  switchEnd: 366,
  cardTitleGap: 16,
  cardFill: [31, 40, 34],
} as const;
const CLOSE_PX = 1;
const STAT_VALUE_TO_LABEL = 4;
const CHANNEL_TOLERANCE = 1;
const LONG_NEXT_TITLE = "Volume 4 · A Quiet Season by the Northern Sea";
const LARGEST_TEXT_SCALE = "2";
const LARGEST_SYSTEM_SCALE = "2";
const LARGEST_APP_SCALE = "1.3";
const SPACELESS_TITLE = "Volume_4_The_Lighthouse_Keeper_and_the_Long_Winter";

const STATS_ROOMS = [280, 320, 360, 412, 480] as const;
const STATS_TEXT_SCALES = [1, 1.3, 1.6, 2, 2.6] as const;
const STATS_SUMMARIES = {
  usual: { readSeconds: 72 * 60, pageCount: 192, secondsPerPage: 23 },
  long: {
    readSeconds: (12 * 60 + 48) * 60,
    pageCount: 1248,
    secondsPerPage: 118,
  },
} as const;
const STATS_GAPS = { android: 16, ios: 16, linux: 8 } as const;
const WIDE_CARD_PX = 480;

const NEVER_ANSWERS = new Promise<never>(() => undefined);

beforeEach(() => {
  Reflect.set(window, "__TAURI_INTERNALS__", {
    invoke: () => NEVER_ANSWERS,
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  overwriteGetLocale(() => "en");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--system-inset-top");
  document.documentElement.style.removeProperty("--system-inset-bottom");
  document.documentElement.style.removeProperty("--text-scale");
  document.documentElement.style.removeProperty("--system-font-scale");
  document.body.replaceChildren();
});

async function onAndroidPhone(
  props: { nextTitle?: string; isSeriesEnd?: boolean } = {},
) {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = "dark";
  document.documentElement.style.setProperty(
    "--system-inset-top",
    `${String(SYSTEM_BARS_PX)}px`,
  );
  document.documentElement.style.setProperty(
    "--system-inset-bottom",
    `${String(SYSTEM_BARS_PX)}px`,
  );
  await page.viewport(PHONE.width, PHONE.height);
  return render(UpNextHarness, props);
}

function boxOf(element: Element | null | undefined): DOMRect {
  if (element === null || element === undefined) {
    throw new Error("the element is not on screen");
  }
  return element.getBoundingClientRect();
}

function boxed(element: Element | undefined): Element {
  if (element === undefined) {
    throw new Error("the card drew no stat");
  }
  return element;
}

function cardHolding(element: Element): Element {
  const card = element.closest("[data-slot=card]");
  if (card === null) {
    throw new Error("the element sits in no card");
  }
  return card;
}

function sectionOf(element: Element): Element {
  const section = element.closest("section");
  if (section === null) {
    throw new Error("the element sits in no section");
  }
  return section;
}

function expectCentredInItsColumn(section: Element): void {
  const column = section.parentElement;
  if (column === null) {
    throw new Error("the section has no column");
  }
  const style = getComputedStyle(column);
  const above =
    boxOf(section).top -
    (boxOf(column).top + Number.parseFloat(style.paddingTop));
  const below =
    boxOf(column).bottom -
    Number.parseFloat(style.paddingBottom) -
    boxOf(section).bottom;
  expectNear(above, below);
}

async function statsOn(
  platform: keyof typeof STATS_GAPS,
  room: number,
  scale: number,
  summary: (typeof STATS_SUMMARIES)[keyof typeof STATS_SUMMARIES],
): Promise<Element[]> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.style.setProperty("--text-scale", String(scale));
  await page.viewport(room, PHONE.height);
  await render(ReadingStats, {
    title: "Volume 3",
    ...summary,
    isOnPhone: platform !== "linux",
  });
  return [
    m.reader_stat_reading(),
    m.reader_stat_pages({ count: summary.pageCount }),
    m.reader_stat_a_page(),
  ].map((label) => {
    const stat = page.getByText(label, { exact: true }).element().parentElement;
    if (stat === null) {
      throw new Error(`the card drew no stat for ${label}`);
    }
    return stat;
  });
}

/** The words a line break runs through, save one too wide for the card alone. */
function wordsBrokenIn(stat: Element, room: number): string[] {
  const broken: string[] = [];
  for (const line of stat.children) {
    const text = line.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("the stat holds more than words");
    }
    for (const word of text.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const pieces = [...range.getClientRects()];
      const width = pieces.reduce((sum, piece) => sum + piece.width, 0);
      const lines = new Set(pieces.map(({ top }) => top));
      if (lines.size > 1 && width <= room) {
        broken.push(word[0]);
      }
    }
  }
  return broken;
}

function isStacked(stats: readonly Element[]): boolean {
  const starts = new Set(stats.map((stat) => boxOf(stat).left));
  const tops = new Set(stats.map((stat) => boxOf(stat).top));
  expect([starts.size, tops.size].toSorted()).toEqual([1, stats.length]);
  return starts.size === 1;
}

/** The width the stats need side by side: the time by its longest word, the two short ones on a line each. */
function roomNeeded(stats: readonly Element[], gap: number): number {
  const widths = stats.map((stat, index) => {
    const copy = stat.cloneNode(true);
    if (!(copy instanceof HTMLElement)) {
      throw new Error("the stat is no element");
    }
    copy.style.cssText = `position: absolute; min-width: 0; max-width: none; width: ${index === 0 ? "min-content" : "max-content"}`;
    document.body.append(copy);
    const { width } = copy.getBoundingClientRect();
    copy.remove();
    return width;
  });
  return widths.reduce((sum, width) => sum + width, 0) + 2 * gap;
}

function channels(colour: string): number[] {
  return [...colour.matchAll(/\d+/g)].slice(0, 3).map(Number);
}

function expectNear(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(CLOSE_PX);
}

test("draws the back arrow as Android's 24px arrow beside the top bar", async () => {
  const screen = await onAndroidPhone();

  const arrow = screen
    .getByRole("link", { name: "Back to Sample Series 04" })
    .element().firstElementChild;

  const box = arrow?.getBoundingClientRect();
  expect([box?.width, box?.height]).toEqual([BACK_ARROW_SIZE, BACK_ARROW_SIZE]);
});

test("sets the back to the series action in the muted ink", async () => {
  const screen = await onAndroidPhone();

  const back = screen.getByRole("link", { name: "Back to the series" });

  expect(getComputedStyle(back.element()).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
});

test("puts the way back where the board's top bar does, as a 40px button", async () => {
  const screen = await onAndroidPhone();

  const back = boxOf(
    screen.getByRole("link", { name: "Back to Sample Series 04" }).element(),
  );

  expect([back.x, back.y, back.width, back.height]).toEqual([
    BOARD.back.x,
    BOARD.back.y,
    BOARD.back.width,
    BOARD.back.height,
  ]);
});

test("centres the page in its column", async () => {
  const screen = await onAndroidPhone();

  const heading = screen
    .getByRole("heading", { name: "Volume 3 finished" })
    .element();

  expectCentredInItsColumn(sectionOf(heading));
});

test("leaves the board's gap between the heading, the card, Skip this screen and the hint", async () => {
  const screen = await onAndroidPhone();

  const subtitle = boxOf(
    screen.getByText("Sample Series 04 · marked as read").element(),
  );
  const card = boxOf(
    cardHolding(screen.getByRole("heading", { name: "Up next" }).element()),
  );
  const skip = boxOf(
    screen.getByRole("switch", { name: "Skip this screen" }).element(),
  );
  const hint = boxOf(
    screen.getByText("Turn the page again to start Volume 4").element(),
  );

  expect([
    card.y - subtitle.bottom,
    skip.y - card.bottom,
    hint.y - skip.bottom,
  ]).toEqual([BOARD.blockGap, BOARD.blockGap, BOARD.blockGap]);
});

test.each([false, true])(
  "sets the hint to turn the page again in Material's 14px body type with 0.25px letter spacing at the end of a series: %s",
  async (isSeriesEnd) => {
    const screen = await onAndroidPhone({ isSeriesEnd });
    const style = getComputedStyle(
      screen.getByText(/^Turn the page again/).element(),
    );

    expect([
      style.fontSize,
      style.lineHeight,
      style.fontWeight,
      style.letterSpacing,
    ]).toEqual(["14px", "20px", "400", "0.25px"]);
  },
);

test("fills the Up next card with the highest surface container, as the board does", async () => {
  const screen = await onAndroidPhone();

  const fill = getComputedStyle(
    cardHolding(screen.getByRole("heading", { name: "Up next" }).element()),
  ).backgroundColor;

  expect(fill).toBe(
    resolvedColour("--android-container-highest", "backgroundColor"),
  );
  const off = channels(fill).map((value, index) =>
    Math.abs(value - (BOARD.cardFill[index] ?? Number.NaN)),
  );
  expect(Math.max(...off)).toBeLessThanOrEqual(CHANNEL_TOLERANCE);
});

test("insets the Up next card's words and buttons by the board's 20px", async () => {
  const screen = await onAndroidPhone();

  const label = screen.getByRole("heading", { name: "Up next" }).element();
  const card = boxOf(cardHolding(label));
  const read = boxOf(
    screen.getByRole("link", { name: "Read Volume 4" }).element(),
  );

  expect([boxOf(label).x - card.x, card.right - read.right]).toEqual([
    BOARD.cardInset,
    BOARD.cardInset,
  ]);
});

test("draws Read and Back to the series as the board's 40px pills across the card, 16 apart", async () => {
  const screen = await onAndroidPhone();
  const read = screen.getByRole("link", { name: /^Read / }).element();
  const back = screen
    .getByRole("link", { name: "Back to the series" })
    .element();

  const readBox = boxOf(read);
  const backBox = boxOf(back);

  expect([readBox.height, backBox.height]).toEqual([40, 40]);
  expect(getComputedStyle(read).borderTopLeftRadius).toBe("20px");
  expect(getComputedStyle(back).borderTopLeftRadius).toBe("20px");
  expect(backBox.width).toBeCloseTo(readBox.width, 0);
  expect(backBox.top - readBox.bottom).toBeCloseTo(16, 0);
});

test("draws the buttons' icons at 20px", async () => {
  const screen = await onAndroidPhone();

  const icons = ["Read Volume 4", "Back to the series"].map((name) =>
    boxOf(
      screen.getByRole("link", { name }).element().querySelector("[data-icon]"),
    ),
  );

  expect(icons.map(({ width, height }) => [width, height])).toEqual([
    [BOARD.buttonIcon, BOARD.buttonIcon],
    [BOARD.buttonIcon, BOARD.buttonIcon],
  ]);
});

test("draws Skip this screen as a flush row, its switch at the end and level with its title", async () => {
  const screen = await onAndroidPhone();

  const row = screen.getByRole("switch", { name: "Skip this screen" });
  const title = boxOf(screen.getByText("Skip this screen").element());
  const track = boxOf(row.element().lastElementChild);

  expect([title.x, track.right, track.y]).toEqual([
    BOARD.rowStart,
    BOARD.switchEnd,
    title.y,
  ]);
  expect(getComputedStyle(row.element()).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
});

test("keeps a long name whole on the Read button, wrapping it rather than cutting it", async () => {
  const screen = await onAndroidPhone({ nextTitle: LONG_NEXT_TITLE });

  const read = screen.getByRole("link", { name: `Read ${LONG_NEXT_TITLE}` });

  await expect.element(read).toBeVisible();
  const label = read.element().querySelector("span:not([data-icon])");
  expect(label === null ? "" : getComputedStyle(label).textOverflow).not.toBe(
    "ellipsis",
  );
  expect(label === null ? 0 : label.scrollWidth - label.clientWidth).toBe(0);
  await expect
    .element(
      screen.getByText(`Turn the page again to start ${LONG_NEXT_TITLE}`),
    )
    .toBeVisible();
});

test("keeps the Read button's words whole at the largest text", async () => {
  document.documentElement.style.setProperty(
    "--text-scale",
    LARGEST_TEXT_SCALE,
  );
  const screen = await onAndroidPhone({ nextTitle: SPACELESS_TITLE });

  const read = screen
    .getByRole("link", { name: `Read ${SPACELESS_TITLE}` })
    .element();

  const label = read.querySelector("span:not([data-icon])");
  expect(label === null ? 0 : label.scrollWidth - label.clientWidth).toBe(0);
  expect(boxOf(read).right).toBeLessThanOrEqual(PHONE.width);
});

test.each([
  {
    title: "Volume 3 finished",
    isSeriesEnd: false,
    like: "text-native-first-launch-title",
  },
  { title: "Volume 4", isSeriesEnd: false, like: "text-native-bar-title" },
  {
    title: "You’ve read every book in this series",
    isSeriesEnd: true,
    like: "text-native-bar-title",
  },
])(
  "draws $title at the largest text no larger than other titles of its size",
  async ({ title, isSeriesEnd, like }) => {
    const root = document.documentElement.style;
    root.setProperty("--text-scale", LARGEST_APP_SCALE);
    root.setProperty("--system-font-scale", LARGEST_SYSTEM_SCALE);
    const screen = await onAndroidPhone({ isSeriesEnd });
    const other = document.createElement("p");
    other.className = like;
    document.body.append(other);

    const drawn = getComputedStyle(
      screen.getByText(title, { exact: true }).element(),
    );

    expect(drawn.fontSize).toBe(getComputedStyle(other).fontSize);
  },
);

test("centres the end of the series in its column, its title 16px over its words", async () => {
  const screen = await onAndroidPhone({ isSeriesEnd: true });

  const heading = screen
    .getByRole("heading", { name: "Volume 3 finished" })
    .element();
  const title = boxOf(
    screen
      .getByRole("heading", { name: "You’ve read every book in this series" })
      .element(),
  );
  const body = boxOf(
    screen.getByText("New books in its folder show up here.").element(),
  );

  expectCentredInItsColumn(sectionOf(heading));
  expect(body.y - title.bottom).toBe(BOARD.cardTitleGap);
});

test("sets each reading stat's value 4px over its label, as the board does", async () => {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = "dark";
  await page.viewport(PHONE.width, PHONE.height);
  await render(ReadingStats, {
    title: "Volume 3",
    readSeconds: 4320,
    pageCount: 192,
    secondsPerPage: 23,
    isOnPhone: true,
  });

  for (const label of ["reading", "pages", "a page"]) {
    const labelBox = page.getByText(label, { exact: true }).element();
    const valueBox = labelBox.previousElementSibling;
    if (valueBox === null) {
      throw new Error(`the card drew no value over ${label}`);
    }
    expect(
      labelBox.getBoundingClientRect().top -
        valueBox.getBoundingClientRect().bottom,
    ).toBe(STAT_VALUE_TO_LABEL);
  }
});

for (const platform of ["android", "ios", "linux"] as const) {
  for (const locale of ["en", "en-XA"] as const) {
    for (const [length, summary] of Object.entries(STATS_SUMMARIES)) {
      test(`stacks a ${length} reading summary only where its words need the room on ${platform} in ${locale}`, async () => {
        overwriteGetLocale(() => locale);
        const drawn = new Set<boolean>();

        for (const room of STATS_ROOMS) {
          for (const scale of STATS_TEXT_SCALES) {
            const at = `${String(room)}px at ${String(scale)}`;
            const stats = await statsOn(platform, room, scale, summary);
            const card = cardHolding(boxed(stats[0]));
            const style = getComputedStyle(card);
            const inside =
              card.clientWidth -
              Number.parseFloat(style.paddingLeft) -
              Number.parseFloat(style.paddingRight);

            const stacked = isStacked(stats);

            drawn.add(stacked);
            expect(
              stats.flatMap((stat) => wordsBrokenIn(stat, inside)),
              at,
            ).toEqual([]);
            expect(card.scrollWidth, at).toBeLessThanOrEqual(card.clientWidth);
            expect(stacked, at).toBe(
              roomNeeded(stats, STATS_GAPS[platform]) > inside,
            );
          }
        }

        expect(drawn).toEqual(new Set([false, true]));
      });
    }
  }
}

test("gives the reading stats a third of the card each on desktop", async () => {
  const stats = await statsOn("linux", WIDE_CARD_PX, 1, STATS_SUMMARIES.usual);

  const [time, pages, pace] = stats.map((stat) => boxOf(stat));

  expect(pages?.width).toBeCloseTo(time?.width ?? 0, 1);
  expect(pace?.width).toBeCloseTo(time?.width ?? 0, 1);
});
