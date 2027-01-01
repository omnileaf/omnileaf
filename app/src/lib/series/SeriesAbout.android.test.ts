import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { resolvedColour } from "../../../tests/components/resolved-colour";
import { wordsBoxOf } from "../../../tests/components/words-box";

import type {
  Platform,
  SeriesDetailSources,
  SeriesOverview,
} from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import SeriesAbout from "./SeriesAbout.svelte";

const PHONE = { width: 400, height: 800 } as const;
const SERIES_ID =
  "0190a3e4-0000-8000-8000-0000000000a1" as SeriesOverview["id"];

const OVERVIEW: SeriesOverview = {
  id: SERIES_ID,
  localNumber: 1,
  title: "Sample Series 04",
  year: null,
  bookCount: 8,
  readCount: 2,
  bookmarkCount: 0,
  connection: { kind: "connected" },
  cover: null,
  folder: "Comics",
  folderPath: [],
  upNext: null,
  format: "Manga",
  creators: [],
  summary:
    "A lighthouse keeper's apprentice spends the winter at the harbour gate writing letters to a sister who never answers, and slowly learns that the sea keeps its own post. ".repeat(
      3,
    ),
  tags: ["Slice of life", "Seinen"],
  related: [],
  secondsLeft: null,
  sections: [],
  volumesRead: null,
  missingVolumes: [],
  lastVolume: null,
};

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
  document.documentElement.removeAttribute("dir");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function heroOn(
  platform: Platform,
  sources?: SeriesDetailSources,
  overview = OVERVIEW,
) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  await render(SeriesAbout, {
    overview,
    sources,
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "comingSoon" },
  });
  const cover = page.getByRole("img", { name: /^Cover of/ }).element();
  const title = page.getByRole("heading", { level: 1 }).element();
  const coverBox = cover.getBoundingClientRect();
  const titleBox = title.getBoundingClientRect();
  const type = getComputedStyle(title);
  return {
    coverWidth: coverBox.width,
    coverCorner: getComputedStyle(cover).borderTopLeftRadius,
    isBesideCover: titleBox.left >= coverBox.right,
    titleTopFromCover: titleBox.top - coverBox.top,
    title: [type.fontSize, type.lineHeight, type.fontWeight, type.textAlign],
  };
}

test("draws an Android phone's series hero as a cover with the title beside it", async () => {
  const drawn = await heroOn("android");

  expect(drawn).toEqual({
    coverWidth: 112,
    coverCorner: "4px",
    isBesideCover: true,
    titleTopFromCover: 4,
    title: ["24px", "32px", "400", "start"],
  });
});

test("tracks an Android phone's credit and count lines 0.25px, as body medium", async () => {
  await heroOn("android", undefined, {
    ...OVERVIEW,
    creators: [{ name: "Author A", roles: ["writer"], seriesCount: 1 }],
  });
  const lines = [/^Story: Author A/, /^Manga · /].map(
    (words) => getComputedStyle(page.getByText(words).element()).letterSpacing,
  );

  expect(lines).toEqual(["0.25px", "0.25px"]);
});

test("keeps an iPhone's series hero a centred stack under the cover", async () => {
  const drawn = await heroOn("ios");

  expect(drawn.isBesideCover).toBe(false);
  expect(drawn.coverWidth).toBe(120);
  expect(drawn.title[3]).toBe("center");
});

async function summaryOn(platform: Platform) {
  await heroOn(platform);
  await expect
    .element(page.getByRole("button", { name: "More" }))
    .toBeVisible();
  const more = page.getByRole("button", { name: "More" }).element();
  const tag = page
    .getByRole("link", { name: "Seinen" })
    .element().firstElementChild;
  if (tag === null) {
    throw new Error("the tag drew no chip");
  }
  const describe = (element: Element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return {
      height: box.height,
      corner: Number.parseFloat(style.borderTopLeftRadius),
      sides: style.paddingLeft,
      type: [style.fontSize, style.lineHeight, style.fontWeight],
      ink: style.color,
    };
  };
  return { more: describe(more), tag: describe(tag) };
}

test("draws an Android phone's More button as a 40px plain pill and its tags as 32px chips", async () => {
  const { more, tag } = await summaryOn("android");

  expect(more.height).toBe(40);
  expect(more.corner).toBeGreaterThanOrEqual(20);
  expect([more.type, more.ink]).toEqual([
    ["14px", "20px", "500"],
    "rgb(50, 106, 77)",
  ]);
  expect(tag).toMatchObject({
    height: 32,
    corner: 8,
    sides: "16px",
    type: ["14px", "20px", "500"],
    ink: "rgb(44, 53, 46)",
  });
});

test("draws an Android phone's More chevron at 20px, as a text button's icon", async () => {
  await summaryOn("android");
  const chevron = page
    .getByRole("button", { name: "More" })
    .element()
    .querySelector("[data-icon='chevron-down']");

  expect(chevron?.getBoundingClientRect().width).toBe(20);
  expect(chevron?.getBoundingClientRect().height).toBe(20);
});

test("tracks an Android phone's summary 0.5px, as body large", async () => {
  await summaryOn("android");
  const summary = page.getByText(OVERVIEW.summary?.trim() ?? "").element();

  expect(getComputedStyle(summary).letterSpacing).toBe("0.5px");
});

test("draws an iPhone's tags as 28px chips", async () => {
  const { tag } = await summaryOn("ios");

  expect(tag.height).toBe(28);
});

test("puts an Android phone's chevron 8px after More, as a text button's gap", async () => {
  await summaryOn("android");
  const more = page.getByRole("button", { name: "More" }).element();
  const chevron = more.querySelector("[data-icon='chevron-down']");
  if (chevron === null) {
    throw new Error("More drew no chevron");
  }

  expect(
    Math.round(chevron.getBoundingClientRect().left - wordsBoxOf(more).right),
  ).toBe(8);
});

test("draws an Android phone's tag outline inside the chip, 16px either side of its name", async () => {
  await summaryOn("android");
  const chip = page
    .getByRole("link", { name: "Seinen" })
    .element().firstElementChild;
  if (chip === null) {
    throw new Error("the tag drew no chip");
  }
  const box = chip.getBoundingClientRect();
  const words = wordsBoxOf(chip);

  expect([
    Math.round(words.left - box.left),
    Math.round(box.right - words.right),
  ]).toEqual([16, 16]);
  expect(getComputedStyle(chip).boxShadow).toContain("rgb(115, 125, 117)");
});

async function tagGapOn(platform: Platform) {
  await summaryOn(platform);
  const first = page.getByRole("link", { name: "Slice of life" }).element();
  const second = page.getByRole("link", { name: "Seinen" }).element();
  return (
    second.getBoundingClientRect().left - first.getBoundingClientRect().right
  );
}

test("spaces an Android phone's tag chips 8px apart", async () => {
  expect(await tagGapOn("android")).toBe(8);
});

test("keeps an iPhone's tag chips 6px apart", async () => {
  expect(await tagGapOn("ios")).toBe(6);
});

async function tagRowGapsOn(platform: Platform) {
  await summaryOn(platform);
  const more = page.getByRole("button", { name: "More" }).element();
  const tags = page.getByRole("list", { name: "Tags" }).element();
  const details = page.getByRole("button", { name: "Details" }).element();
  return [
    tags.getBoundingClientRect().top - more.getBoundingClientRect().bottom,
    details.getBoundingClientRect().top - tags.getBoundingClientRect().bottom,
  ];
}

test("keeps an Android phone's tags 12px under More and 12px over Details", async () => {
  expect(await tagRowGapsOn("android")).toEqual([12, 12]);
});

test("sets an iPhone's tags 8px under More's target and 24px over Details", async () => {
  expect(await tagRowGapsOn("ios")).toEqual([8, 24]);
});

async function detailsOn(platform: Platform) {
  await heroOn(platform);
  await page.getByRole("button", { name: "Details" }).click();
  const terms = [...document.querySelectorAll("dt")];
  const first = terms[0];
  const value = first?.nextElementSibling;
  if (first === undefined || value === null || value === undefined) {
    throw new Error("the details drew no rows");
  }
  const list = first.closest("dl")?.getBoundingClientRect();
  const row = (
    first.parentElement?.tagName === "DIV" ? first.parentElement : first
  ).getBoundingClientRect();
  const type = (element: Element) => {
    const style = getComputedStyle(element);
    return [style.fontSize, style.lineHeight, style.color];
  };
  return {
    isStacked:
      value.getBoundingClientRect().top >= first.getBoundingClientRect().bottom,
    row: [row.height, row.left - (list?.left ?? 0)],
    term: type(first),
    value: type(value),
    card: getComputedStyle(first.closest("[data-slot=card]") ?? document.body)
      .borderTopWidth,
  };
}

test("draws an Android phone's details as flush two-line rows", async () => {
  const drawn = await detailsOn("android");

  expect(drawn).toEqual({
    isStacked: true,
    row: [72, 0],
    term: ["16px", "24px", "rgb(44, 53, 46)"],
    value: ["14px", "20px", "rgb(88, 97, 90)"],
    card: "0px",
  });
});

test("builds an Android phone's details once they are first opened, and keeps them after", async () => {
  await heroOn("android");
  const details = page.getByRole("button", { name: "Details" });
  const rows = () => document.querySelectorAll("dt").length;
  const closed = rows();

  await details.click();
  const opened = rows();
  await details.click();

  expect(closed).toBe(0);
  expect(opened).toBeGreaterThan(0);
  expect(rows()).toBe(opened);
});

test("draws an iPhone's details as names over values in the row's own plate", async () => {
  const drawn = await detailsOn("ios");
  const row = page.getByRole("button", { name: "Details" }).element();
  const list = document.querySelector("dl");
  const plate = row.parentElement;

  expect(drawn.isStacked).toBe(true);
  expect(drawn.row).toEqual([72, 0]);
  expect(drawn.term.slice(0, 2)).toEqual(["15px", "20px"]);
  expect(drawn.value.slice(0, 2)).toEqual(["17px", "22px"]);
  expect(plate?.contains(list)).toBe(true);
  expect(list?.closest("[data-slot=card]")).toBeNull();
  expect(list?.getBoundingClientRect().top).toBe(
    row.getBoundingClientRect().bottom,
  );
});

const SOURCED: SeriesDetailSources = {
  title: "folderName",
  creators: null,
  year: null,
};
const ORDER_LINE =
  "Your edits come first, then the files, then the folder and file names.";

function middle(box: DOMRect): number {
  return box.top + box.height / 2;
}

async function sourcedDetailsOn(platform: Platform) {
  await heroOn(platform, SOURCED);
  await page.getByRole("button", { name: "Details" }).click();
  await expect
    .element(page.getByText("From the folder name", { exact: true }))
    .toBeVisible();
  return {
    order: page.getByText(ORDER_LINE, { exact: true }).query(),
    source: page.getByText("From the folder name", { exact: true }).element(),
    firstRow: document.querySelector("dt")?.parentElement ?? null,
  };
}

const EVERY_ROLE: SeriesOverview["creators"] = [
  { name: "Author G", roles: ["translator"], seriesCount: 1 },
  { name: "Author J", roles: ["editor"], seriesCount: 1 },
  { name: "Author N", roles: [], seriesCount: 1 },
  { name: "Author F", roles: ["coverArtist"], seriesCount: 1 },
  { name: "Author E", roles: ["letterer"], seriesCount: 1 },
  { name: "Author D", roles: ["colourist"], seriesCount: 1 },
  { name: "Author K", roles: ["inker"], seriesCount: 1 },
  { name: "Author A", roles: ["writer", "penciller"], seriesCount: 1 },
];

test.each(["android", "ios"] as const)(
  "lists everyone under a %s Details row per role, in the edit list's order",
  async (platform) => {
    await heroOn(platform, undefined, { ...OVERVIEW, creators: EVERY_ROLE });
    await page.getByRole("button", { name: "Details" }).click();

    const rows = [...document.querySelectorAll("dt")].map((term) => [
      term.textContent.trim(),
      term.nextElementSibling?.textContent.replace(/\s+/g, " ").trim(),
    ]);

    expect(rows).toEqual([
      ["Title", "Sample Series 04"],
      ["Story", "Author A"],
      ["Art", "Author K, Author A"],
      ["Colours", "Author D"],
      ["Letters", "Author E"],
      ["Cover", "Author F"],
      ["Translation", "Author G"],
      ["Editing", "Author J"],
      ["By", "Author N"],
      ["Format", "Manga"],
    ]);
  },
);

test("says the order details win in at the top of an Android phone's details", async () => {
  const { order, firstRow } = await sourcedDetailsOn("android");
  if (!(order instanceof HTMLElement) || firstRow === null) {
    throw new Error("the details drew no order line above their rows");
  }
  const style = getComputedStyle(order);

  expect(order.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    firstRow.getBoundingClientRect().top,
  );
  expect([
    style.fontSize,
    style.lineHeight,
    style.letterSpacing,
    style.color,
    style.paddingInlineStart,
    style.paddingInlineEnd,
    style.paddingBlockEnd,
  ]).toEqual([
    "14px",
    "20px",
    "0.25px",
    "rgb(88, 97, 90)",
    "16px",
    "16px",
    "8px",
  ]);
});

test("draws where an Android phone's detail came from as a footnote line with its icon", async () => {
  const { source } = await sourcedDetailsOn("android");
  const icon = source.querySelector("[data-icon]");
  if (icon === null) {
    throw new Error("the source line drew no icon");
  }
  const style = getComputedStyle(source);
  const iconBox = icon.getBoundingClientRect();

  expect(icon.getAttribute("data-icon")).toBe("folder");
  expect([iconBox.width, iconBox.height]).toEqual([14, 14]);
  expect(
    Math.abs(middle(iconBox) - middle(source.getBoundingClientRect())),
  ).toBeLessThanOrEqual(1);
  expect([
    style.fontSize,
    style.lineHeight,
    style.letterSpacing,
    style.color,
    style.columnGap,
    style.marginBlockStart,
  ]).toEqual(["12px", "16px", "0.4px", "rgb(88, 97, 90)", "4px", "2px"]);
});

test("starts an Android phone's show all creators at the order line", async () => {
  await heroOn("android", SOURCED, {
    ...OVERVIEW,
    creators: [
      { name: "Author A", roles: ["writer"], seriesCount: 1 },
      { name: "Author B", roles: ["writer"], seriesCount: 1 },
      { name: "Author C", roles: ["penciller"], seriesCount: 1 },
    ],
  });

  await page
    .getByRole("button", { name: "+1 more, show all 3 creators in Details" })
    .click();

  const order = page.getByText(ORDER_LINE, { exact: true });
  await expect.element(order).toBeVisible();
  await expect
    .poll(() => document.activeElement?.contains(order.element()))
    .toBe(true);
});

test("keeps an iPhone's details without the order line or source icons", async () => {
  const { order, source } = await sourcedDetailsOn("ios");

  expect(order).toBeNull();
  expect(source.querySelector("[data-icon]")).toBeNull();
});

const NUMBERED: SeriesOverview = {
  ...OVERVIEW,
  year: 2019,
  numbering: {
    volumes: { ranges: [{ first: 1, last: 3 }], moreRanges: 0 },
    looseChapters: { ranges: [{ first: 97, last: 99 }], moreRanges: 0 },
  },
  lastVolume: 3,
};
const NUMBERS_SOURCED: SeriesDetailSources = {
  title: null,
  year: "folderName",
  creators: null,
  volumes: "fileName",
  chapters: "fileName",
  format: "files",
};
const NOTHING_SOURCED: SeriesDetailSources = {
  title: null,
  year: null,
  creators: null,
};

function sourceUnder(term: string) {
  const row = [...document.querySelectorAll("dt")].find(
    (shown) => shown.textContent.trim() === term,
  );
  const line = row?.nextElementSibling?.querySelector("span");
  if (row === undefined) {
    throw new Error(`the details drew no ${term} row`);
  }
  return line === null || line === undefined
    ? null
    : {
        words: line.textContent.trim(),
        icon: line.querySelector("[data-icon]")?.getAttribute("data-icon"),
        looksAsUnderYear:
          line.className === sourceUnderYear()?.className &&
          line.className !== "",
      };
}

function sourceUnderYear() {
  return [...document.querySelectorAll("dt")]
    .find((shown) => shown.textContent.trim() === "Year")
    ?.nextElementSibling?.querySelector("span");
}

async function numberedDetailsOn(
  platform: Platform,
  sources?: SeriesDetailSources,
) {
  await heroOn(platform, sources, NUMBERED);
  await page.getByRole("button", { name: "Details" }).click();
  await expect
    .element(page.getByRole("term").filter({ hasText: "Format" }))
    .toBeVisible();
}

test("says where an Android phone's Volumes, Chapters and Format came from as under Year", async () => {
  await numberedDetailsOn("android", NUMBERS_SOURCED);

  expect(
    ["Volumes", "Chapters", "Format"].map((term) => sourceUnder(term)),
  ).toEqual([
    { words: "From the file names", icon: "file-text", looksAsUnderYear: true },
    { words: "From the file names", icon: "file-text", looksAsUnderYear: true },
    {
      words: "From the files (ComicInfo.xml)",
      icon: "file-text",
      looksAsUnderYear: true,
    },
  ]);
});

test.each([
  ["no source for them", NOTHING_SOURCED],
  ["no sources at all", undefined],
])(
  "draws no line under an Android phone's Volumes, Chapters or Format given %s",
  async (_, sources) => {
    await numberedDetailsOn("android", sources);

    expect(
      ["Volumes", "Chapters", "Format"].map((term) => sourceUnder(term)),
    ).toEqual([null, null, null]);
  },
);

test("says where an iPhone's Format came from as under Year, without an icon", async () => {
  await numberedDetailsOn("ios", NUMBERS_SOURCED);

  expect(sourceUnder("Format")).toEqual({
    words: "From the files (ComicInfo.xml)",
    icon: undefined,
    looksAsUnderYear: true,
  });
});

const TABLET = { width: 900, height: 800 } as const;

const EVERY_KIND: SeriesOverview = {
  ...OVERVIEW,
  bookCount: 20,
  sections: [
    { section: "volumes", bookCount: 12, readCount: 0 },
    { section: "chapters", bookCount: 6, readCount: 0 },
    { section: "specials", bookCount: 2, readCount: 0 },
  ],
  volumesRead: { volumes: 12, read: 9 },
};

async function countLineOn(
  platform: Platform,
  size: { readonly width: number; readonly height: number } = PHONE,
) {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  const screen = await render(SeriesAbout, {
    overview: EVERY_KIND,
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "comingSoon" },
  });
  return screen
    .getByText(/^Manga · /)
    .element()
    .textContent.trim();
}

async function folderLineOn(platform: Platform) {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  const screen = await render(SeriesAbout, {
    overview: { ...OVERVIEW, folderPath: ["Sample Series 04"] },
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "comingSoon" },
  });
  return screen
    .getByRole("img", { name: "Folder" })
    .element()
    .parentElement?.textContent.replaceAll(/\s+/gu, " ")
    .trim();
}

test("names an Android phone's linked folder and then the series' own folder", async () => {
  const line = await folderLineOn("android");

  expect(line).toBe("Comics › Sample Series 04");
});

test("tracks an Android phone's folder line 0.4px, as body small, not the meta line's 0.25px", async () => {
  await folderLineOn("android");
  const folders = ["Comics", "› Sample Series 04"].map((words) => {
    const style = getComputedStyle(
      page.getByText(words, { exact: true }).element(),
    );
    return [style.fontSize, style.lineHeight, style.letterSpacing];
  });

  expect(folders).toEqual([
    ["12px", "16px", "0.4px"],
    ["12px", "16px", "0.4px"],
  ]);
});

const LARGEST_TEXT_SCALE = "2";
const LONG_NAME = "A Very Long Folder Name That Cannot Fit Beside The Cover";
const OWN_FOLDER = "Folder 04";

interface FolderParts {
  readonly line: DOMRect;
  readonly linked: { box: DOMRect; isCut: boolean };
  readonly own: { box: DOMRect; isCut: boolean };
}

async function folderPartsOn(
  folder: string,
  ownFolder: string,
  scale: string,
): Promise<FolderParts> {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.style.setProperty("--text-scale", scale);
  followCorePlatform("android");
  const screen = await render(SeriesAbout, {
    overview: { ...OVERVIEW, folder, folderPath: [ownFolder] },
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "comingSoon" },
  });
  const part = (name: string) => {
    const element = screen.getByText(name, { exact: true }).element();
    return {
      box: element.getBoundingClientRect(),
      isCut: element.scrollWidth > element.clientWidth,
    };
  };
  const line = screen
    .getByRole("img", { name: "Folder" })
    .element()
    .parentElement?.getBoundingClientRect();
  if (line === undefined) {
    throw new Error("the folder line has no box");
  }
  return { line, linked: part(folder), own: part(`› ${ownFolder}`) };
}

test("cuts a long linked folder's name to keep the series' own folder whole", async () => {
  const { line, linked, own } = await folderPartsOn(LONG_NAME, OWN_FOLDER, "1");

  expect({
    isLinkedCut: linked.isCut,
    isOwnCut: own.isCut,
    isOwnInside: own.box.right <= line.right + 0.5,
  }).toEqual({ isLinkedCut: true, isOwnCut: false, isOwnInside: true });
});

test("shares the line equally between two folder names too long for half of it", async () => {
  const { line, linked, own } = await folderPartsOn(
    LONG_NAME,
    OWN_FOLDER,
    LARGEST_TEXT_SCALE,
  );

  expect({
    isLinkedCut: linked.isCut,
    isOwnCut: own.isCut,
    widthDifference: Math.round(Math.abs(linked.box.width - own.box.width)),
    isOwnInside: own.box.right <= line.right + 0.5,
  }).toEqual({
    isLinkedCut: true,
    isOwnCut: true,
    widthDifference: 0,
    isOwnInside: true,
  });
});

test.each(["1", LARGEST_TEXT_SCALE])(
  "cuts a series' own folder at its end only when it alone does not fit at text scale %s",
  async (scale) => {
    const { line, own } = await folderPartsOn("Comics", LONG_NAME, scale);

    expect({
      isOwnCut: own.isCut,
      isOwnInside: own.box.right <= line.right + 0.5,
    }).toEqual({ isOwnCut: true, isOwnInside: true });
  },
);

test.each(["1", LARGEST_TEXT_SCALE])(
  "keeps a short linked folder's name whole beside a series' own folder that is cut at text scale %s",
  async (scale) => {
    const { linked, own } = await folderPartsOn("Comics", LONG_NAME, scale);

    expect({ isLinkedCut: linked.isCut, isOwnCut: own.isCut }).toEqual({
      isLinkedCut: false,
      isOwnCut: true,
    });
  },
);

test("keeps the series' own folder whole when the page reads right to left", async () => {
  document.documentElement.dir = "rtl";

  const { line, linked, own } = await folderPartsOn(LONG_NAME, OWN_FOLDER, "1");

  expect({
    isLinkedCut: linked.isCut,
    isOwnCut: own.isCut,
    isOwnInside: own.box.left >= line.left - 0.5,
  }).toEqual({ isLinkedCut: true, isOwnCut: false, isOwnInside: true });
});

test("keeps naming only the linked folder on an iPhone", async () => {
  const line = await folderLineOn("ios");

  expect(line).toBe("Comics");
});

test("counts an Android phone's series kind by kind under its name", async () => {
  const line = await countLineOn("android");

  expect(line).toBe("Manga · 12 volumes · 6 chapters · 2 specials");
});

test("keeps counting books under the name on an iPhone", async () => {
  const line = await countLineOn("ios");

  expect(line).toBe("Manga · 20 books");
});

test("counts an Android tablet's series kind by kind too", async () => {
  const line = await countLineOn("android", TABLET);

  expect(line).toBe("Manga · 12 volumes · 6 chapters · 2 specials");
});

async function aboutOn(
  platform: Platform,
  connection: SeriesOverview["connection"],
  size: { readonly width: number; readonly height: number } = PHONE,
) {
  await page.viewport(size.width, size.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
  return render(SeriesAbout, {
    overview: { ...OVERVIEW, connection },
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "comingSoon" },
  });
}

test("dims the cover and tags the count line of a series that isn't connected on an Android phone", async () => {
  const screen = await aboutOn("android", { kind: "notConnected" });

  const cover = screen.getByRole("img", { name: /^Cover of/ }).element();

  const tag = screen.getByText("Not connected");

  await expect.element(tag).toBeVisible();
  expect(tag.element().closest("p")?.textContent).toMatch(/^Manga · 8 books/);
  expect(getComputedStyle(cover).opacity).toBe("0.45");
});

test("leaves a partly connected series' cover and count line as they are on an Android phone", async () => {
  const screen = await aboutOn("android", {
    kind: "partlyConnected",
    booksNotConnected: 2,
  });

  const cover = screen.getByRole("img", { name: /^Cover of/ }).element();

  expect({
    tags: screen.getByText("Not connected").elements().length,
    opacity: getComputedStyle(cover).opacity,
  }).toEqual({ tags: 0, opacity: "1" });
});

test.each([
  ["iPhone", undefined],
  ["iPad", TABLET],
] as const)(
  "dims the cover and tags the count line of a series that isn't connected on an %s",
  async (_device, size) => {
    const screen = await aboutOn("ios", { kind: "notConnected" }, size);

    const tag = screen.getByText("Not connected");
    await expect.element(tag).toBeVisible();
    expect({
      opacity: getComputedStyle(
        screen.getByRole("img", { name: /^Cover of/ }).element(),
      ).opacity,
      ground: getComputedStyle(tag.element()).backgroundColor,
    }).toEqual({
      opacity: "0.45",
      ground: resolvedColour("--color-danger-soft", "backgroundColor"),
    });
  },
);

test("tags no series that isn't connected on a desktop", async () => {
  const screen = await aboutOn("linux", { kind: "notConnected" });

  expect(screen.getByText("Not connected").elements()).toHaveLength(0);
});

test("dims the cover and tags the count line of a series that isn't connected on an Android tablet", async () => {
  const screen = await aboutOn("android", { kind: "notConnected" }, TABLET);

  const cover = screen.getByRole("img", { name: /^Cover of/ }).element();

  await expect.element(screen.getByText("Not connected")).toBeVisible();
  expect(getComputedStyle(cover).opacity).toBe("0.45");
});

async function detailsRowIconsOn(platform: Platform): Promise<string[]> {
  await heroOn(platform);
  const row = page.getByRole("button", { name: "Details" }).element();
  const icons = row.querySelectorAll("[data-icon]");
  return [...icons].map((icon) => getComputedStyle(icon).color);
}

test("draws an Android phone's Details row with a muted lead icon and an ink chevron", async () => {
  expect(await detailsRowIconsOn("android")).toEqual([
    "rgb(88, 97, 90)",
    "rgb(44, 53, 46)",
  ]);
});

test("draws an iPhone's Details row with an accent lead icon and a muted chevron", async () => {
  const [lead, chevron] = await detailsRowIconsOn("ios");

  expect([lead, chevron]).not.toContain(undefined);
  expect(lead).not.toBe(chevron);
  expect(lead).toBe(resolvedColour("--color-accent", "color"));
});

test("sets an Android phone's Edit details 16px in from both edges, like the cards above it", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  await render(SeriesAbout, {
    overview: OVERVIEW,
    cover: { kind: "none" },
    coverUrl: () => "",
    isWide: false,
    onMarkAll: () => Promise.resolve(),
    editing: { kind: "offered", onEdit: () => undefined },
  });
  await page.getByRole("button", { name: "Details" }).click();

  const edit = page
    .getByRole("button", { name: "Edit details" })
    .element()
    .getBoundingClientRect();
  const details = document.querySelector("dl")?.getBoundingClientRect();

  expect([
    edit.left - (details?.left ?? Number.NaN),
    (details?.right ?? Number.NaN) - edit.right,
  ]).toEqual([16, 16]);
});
