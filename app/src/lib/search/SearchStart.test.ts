import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import { FILTER_CONDITIONS } from "#lib/library/library-listing.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { filterWords } from "./condition-labels";
import type { RecentSearch } from "./recent-searches.svelte";
import SearchStart from "./SearchStart.svelte";

const PHONE = { width: 390, height: 800 } as const;
const TABLET = { width: 1024, height: 800 } as const;
const UPRIGHT_TABLET = { width: 800, height: 1280 } as const;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--text-scale");
  document.body.replaceChildren();
});

const RECENT = [
  { text: "harbour gate", atMs: 0 },
  { text: "unread manga", atMs: 0 },
] as const;

async function startOn(
  platform: "ios" | "android",
  size: { width: number; height: number },
  recent: readonly RecentSearch[] = [],
  isGrouped = platform === "ios" && size === PHONE,
) {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  const ground = document.createElement("div");
  if (isGrouped) {
    ground.dataset.ground = "grouped";
  }
  document.body.append(ground);
  await render(SearchStart, {
    target: ground,
    props: {
      recent,
      nowMs: 0,
      isGrouped,
      onRun: () => undefined,
      onClear: () => undefined,
    },
  });
}

function rowsOf(section: string): HTMLElement {
  const list = page
    .getByRole("region", { name: section })
    .getByRole("list")
    .element();
  if (!(list instanceof HTMLElement)) {
    throw new Error(`no rows under ${section}`);
  }
  return list;
}

function plateOf(list: HTMLElement) {
  const style = getComputedStyle(list);
  return { fill: style.backgroundColor, corner: style.borderTopLeftRadius };
}

function rowOf(text: string) {
  const title = page.getByText(text, { exact: true }).element();
  const row = title.closest("li");
  if (row === null) {
    throw new Error(`no row for ${text}`);
  }
  const titleStyle = getComputedStyle(title);
  return {
    height: row.getBoundingClientRect().height,
    titleStart:
      title.getBoundingClientRect().left - row.getBoundingClientRect().left,
    titleSize: titleStyle.fontSize,
    titleWeight: titleStyle.fontWeight,
  };
}

function word(text: string): HTMLElement {
  const element = page.getByText(text, { exact: true }).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error(`no typed filter called ${text}`);
  }
  return element;
}

test("draws each typed filter as a 28 point capsule on the control fill on an iPhone", async () => {
  await startOn("ios", PHONE);

  for (const text of Object.values(filterWords())) {
    const chip = word(text);
    const style = getComputedStyle(chip);

    expect({
      isCapsule:
        Number.parseFloat(style.borderTopLeftRadius) >=
        chip.getBoundingClientRect().height / 2,
      height: chip.getBoundingClientRect().height,
      fill: style.backgroundColor,
      isMono: style.fontFamily.includes("mono"),
    }).toEqual({
      isCapsule: true,
      height: 28,
      fill: resolvedColour("--color-native-button-outline", "backgroundColor"),
      isMono: true,
    });
  }
});

test("puts the example sentence above the typed filters on an iPhone", async () => {
  await startOn("ios", PHONE);

  const example = page.getByText(/^For example/).element();

  expect(example.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    word(filterWords().unread).getBoundingClientRect().top,
  );
});

test("keeps the code tags and the sentence below them on an iPad", async () => {
  await startOn("ios", TABLET);

  const example = page.getByText(/^For example/).element();

  expect(example.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    word(filterWords().unread).getBoundingClientRect().bottom,
  );
  expect(getComputedStyle(word(filterWords().unread)).fontFamily).toContain(
    "mono",
  );
});

test("sets the section headings in 17 point semibold muted type on an iPhone", async () => {
  await startOn("ios", PHONE);

  const heading = getComputedStyle(
    page.getByRole("heading", { name: "Type a filter to narrow" }).element(),
  );

  expect({ size: heading.fontSize, weight: heading.fontWeight }).toEqual({
    size: "17px",
    weight: "590",
  });
});

test("sets the recent searches and what can be searched as grouped rows on raised plates on an iPhone", async () => {
  await startOn("ios", PHONE, RECENT);

  const plates = [rowsOf("Recent searches"), rowsOf("You can search for")].map(
    plateOf,
  );

  expect(plates).toEqual(
    Array(2).fill({
      fill: resolvedColour("--native-color-group", "backgroundColor"),
      corner: "26px",
    }),
  );
  expect([rowOf("unread manga"), rowOf("Title or series")]).toEqual(
    Array(2).fill({
      height: 52,
      titleStart: 58,
      titleSize: "17px",
      titleWeight: "400",
    }),
  );
});

test("starts the rule between grouped rows level with their titles on an iPhone", async () => {
  await startOn("ios", PHONE, RECENT);

  const second = rowsOf("Recent searches").children.item(1);
  if (second === null) {
    throw new Error("no second recent search");
  }

  expect(getComputedStyle(second, "::after").insetInlineStart).toBe("58px");
});

test("puts Clear in a 34 point plain button beside the recent searches heading on an iPhone", async () => {
  await startOn("ios", PHONE, RECENT);

  const clear = page.getByRole("button", { name: "Clear" }).element();

  expect(clear.getBoundingClientRect().height).toBe(34);
});

test("draws the recent searches as plain Material rows on an Android phone, a 24px icon 16px in from the edge", async () => {
  await startOn("android", PHONE, RECENT);

  expect(plateOf(rowsOf("Recent searches"))).toEqual({
    fill: "rgba(0, 0, 0, 0)",
    corner: "0px",
  });
  expect(rowOf("unread manga").titleStart).toBe(56);
});

test("ends Clear 8px in from the edge the recent searches' rows run to on an Android phone", async () => {
  await startOn("android", PHONE, RECENT);

  const clear = page.getByRole("button", { name: "Clear" }).element();
  const rows = rowsOf("Recent searches");

  expect(
    rows.getBoundingClientRect().right - clear.getBoundingClientRect().right,
  ).toBe(8);
});

test("keeps the plain divided rows on an iPhone when the page leaves the start ungrouped", async () => {
  await startOn("ios", PHONE, RECENT, false);

  expect(plateOf(rowsOf("Recent searches"))).toEqual({
    fill: "rgba(0, 0, 0, 0)",
    corner: "0px",
  });
  expect(rowOf("unread manga").titleStart).toBe(28);
});

function wordsRow() {
  const title = page.getByText("Words inside books", { exact: true }).element();
  const column = title.parentElement;
  if (column === null) {
    throw new Error("no text column for Words inside books");
  }
  return {
    title: title.getBoundingClientRect(),
    note: page
      .getByText("Coming with books", { exact: true })
      .element()
      .getBoundingClientRect(),
    column: column.getBoundingClientRect(),
  };
}

test("sets the Coming with books note on the title's line after it on an Android phone", async () => {
  await startOn("android", PHONE);

  const { title, note, column } = wordsRow();

  expect(note.top).toBeLessThan(title.bottom);
  expect(note.left).toBeGreaterThan(title.right);
  expect(note.right).toBeCloseTo(column.right, 0);
});

test("centres the Coming with books note on its title's line on an Android phone, as a row's trailing text", async () => {
  await startOn("android", PHONE);

  const { title, note } = wordsRow();

  expect(note.top + note.height / 2).toBeCloseTo(
    title.top + title.height / 2,
    0,
  );
});

test("scales the Coming with books note in its label small role at the largest text on an Android phone", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  await startOn("android", PHONE);

  const note = getComputedStyle(
    page.getByText("Coming with books", { exact: true }).element(),
  );

  expect([
    note.fontSize,
    note.lineHeight,
    note.fontWeight,
    note.letterSpacing,
  ]).toEqual(["22px", "32px", "500", "1px"]);
});

test("drops the Coming with books note under its title on an Android phone at the largest text", async () => {
  document.documentElement.style.setProperty("--text-scale", "2");
  await startOn("android", PHONE);

  const { title, note } = wordsRow();

  expect(note.top).toBeGreaterThanOrEqual(title.bottom);
  expect(note.left).toBe(title.left);
});

const SOON_WORDS = ["downloaded", "manga", "books", "18+"] as const;

function typedWords(): readonly HTMLElement[] {
  const list = page
    .getByRole("region", { name: "Type a filter to narrow" })
    .getByRole("list")
    .element();
  return [...list.querySelectorAll<HTMLElement>("code")];
}

function visibleWord(word: HTMLElement): string {
  const shown = word.querySelector("[aria-hidden='true']") ?? word;
  return shown.textContent.trim();
}

for (const [platform, phone, size] of [
  ["android", "an Android phone", PHONE],
  ["android", "an Android tablet on its side", TABLET],
  ["android", "an Android tablet held upright", UPRIGHT_TABLET],
  ["ios", "an iPhone", PHONE],
] as const) {
  test(`lists all seven typed filters on ${phone}, the four that cannot narrow a search yet last`, async () => {
    await startOn(platform, size);

    expect(typedWords().map(visibleWord)).toEqual([
      ...Object.values(filterWords()),
      ...SOON_WORDS,
    ]);
  });

  test(`tells a screen reader which typed filters are coming soon on ${phone}`, async () => {
    await startOn(platform, size);

    const words = typedWords();
    const live = words.slice(0, FILTER_CONDITIONS.length);
    const soon = words.slice(FILTER_CONDITIONS.length);

    expect(soon).toHaveLength(SOON_WORDS.length);
    expect(live.map((each) => each.textContent.trim())).toEqual(
      Object.values(filterWords()),
    );
    expect(
      soon.map((each) => each.querySelector(".sr-only")?.textContent.trim()),
    ).toEqual(SOON_WORDS.map((word) => `${word}, coming soon`));
    expect(
      soon.every((each) => each.querySelector("[aria-hidden='true']") !== null),
    ).toBe(true);
  });

  test(`draws the typed filters coming soon in the muted colour at full opacity, their spoken suffix hidden, on ${phone}`, async () => {
    await startOn(platform, size);

    const words = typedWords();
    const live = words.slice(0, FILTER_CONDITIONS.length);
    const soon = words.slice(FILTER_CONDITIONS.length);

    expect(soon).toHaveLength(SOON_WORDS.length);
    for (const word of live) {
      expect(getComputedStyle(word).color).toBe(
        resolvedColour("--color-foreground", "color"),
      );
    }
    for (const word of soon) {
      expect(getComputedStyle(word).color).toBe(
        resolvedColour("--color-muted", "color"),
      );
      expect(getComputedStyle(word).opacity).toBe("1");
      const spoken = word.querySelector(".sr-only")?.getBoundingClientRect();
      expect([spoken?.width, spoken?.height]).toEqual([1, 1]);
    }
  });
}

test("keeps the three typed filters the app understands on an iPad", async () => {
  await startOn("ios", TABLET);

  expect(typedWords().map(visibleWord)).toEqual(Object.values(filterWords()));
});

const EVERY_WAY = [
  "Title or series",
  "Writer or artist",
  "Tag",
  "Chapter title",
  "Words inside books",
] as const;

function waysListed(): readonly (string | undefined)[] {
  return [...rowsOf("You can search for").children].map((row) =>
    row.querySelector("[data-slot='item-title']")?.textContent.trim(),
  );
}

test.each([
  ["on its side", TABLET],
  ["held upright", UPRIGHT_TABLET],
] as const)(
  "lists the five things to look through on an Android tablet %s, as on the phone",
  async (_, size) => {
    await startOn("android", size);

    expect(waysListed()).toEqual(EVERY_WAY);
    expect(rowOf("Title or series").titleStart).toBe(56);
    await expect
      .element(page.getByText("Coming with books", { exact: true }))
      .toBeVisible();
  },
);

test("keeps the one thing to look through and its example on an iPad", async () => {
  await startOn("ios", TABLET);

  expect(waysListed()).toEqual(["Title or series"]);
});

test("sets a recent search's day in Android's label small on an Android tablet", async () => {
  await startOn("android", TABLET, RECENT);

  const day = rowsOf("Recent searches").querySelector(
    "[data-slot='item-title'] + span",
  );
  if (day === null) {
    throw new Error("no day beside a recent search");
  }
  const { fontSize, lineHeight, fontWeight, letterSpacing } =
    getComputedStyle(day);

  expect([fontSize, lineHeight, fontWeight, letterSpacing]).toEqual([
    "11px",
    "16px",
    "500",
    "0.5px",
  ]);
});

function exampleTextTop(): number {
  const example = page.getByText(/^For example/).element();
  return (
    example.getBoundingClientRect().top +
    parseFloat(getComputedStyle(example).paddingBlockStart)
  );
}

function lastTypedWordBottom(): number {
  const item = typedWords().at(-1)?.closest("li");
  return item?.getBoundingClientRect().bottom ?? Number.NaN;
}

test("starts the example sentence's text 12px under the typed filters on an Android phone", async () => {
  await startOn("android", PHONE);

  expect(exampleTextTop() - lastTypedWordBottom()).toBeCloseTo(12, 0);
});

test.each([
  ["an Android tablet", "android", 4],
  ["an iPad", "ios", 8],
] as const)(
  "starts the example sentence's text under the typed filters on %s",
  async (_, platform, gap) => {
    await startOn(platform, TABLET);

    expect(exampleTextTop() - lastTypedWordBottom()).toBeCloseTo(gap, 0);
  },
);

test("dims Words inside books on an iPhone, its note at the row's end", async () => {
  await startOn("ios", PHONE);

  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Words inside books" });
  const title = page.getByText("Words inside books", { exact: true });
  const note = page.getByText("Coming with books", { exact: true });
  const shownAt = (element: Element) => {
    let shown = 1;
    for (let at: Element | null = element; at; at = at.parentElement) {
      shown *= Number.parseFloat(getComputedStyle(at).opacity);
    }
    return shown;
  };

  expect([shownAt(title.element()), shownAt(note.element())]).toEqual([
    0.38, 0.38,
  ]);
  expect(shownAt(row.element())).toBe(1);
  expect(row.element().querySelector("[data-slot=item-media]")).toSatisfy(
    (icon: Element | null) => icon !== null && shownAt(icon) === 1,
  );
  expect(shownAt(page.getByText("Tag", { exact: true }).element())).toBe(1);
});

test("leaves Words inside books undimmed on an Android phone", async () => {
  await startOn("android", PHONE);

  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Words inside books" });

  for (const part of row.element().querySelectorAll("span")) {
    expect(getComputedStyle(part).opacity).toBe("1");
  }
});
