import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BookPlace, OpenedBook } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { seriesIdIn } from "#lib/series/series-id.ts";

import { resolvedColour } from "../../../tests/components/resolved-colour";

import BookProblem from "./BookProblem.svelte";
import DamagedBook from "./DamagedBook.svelte";
import { bookIdIn } from "./opened-book.ts";
import UnsupportedBook from "./UnsupportedBook.svelte";
import { leavesNowhere, seriesWayBackOf } from "./way-back-for-tests";

const BOOK = bookIdIn("0190a3e4-0000-8000-8000-0000000000b6");
const SERIES = seriesIdIn("0190a3e4-0000-8000-8000-0000000000a4");
const PHONE = { width: 390, height: 844 };
const TABLET = { width: 900, height: 800 };

afterEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--system-inset-top");
  document.documentElement.style.removeProperty("--system-inset-bottom");
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.removeAttribute("dir");
  document.body.replaceChildren();
});

function place(): BookPlace {
  if (BOOK === undefined || SERIES === undefined) {
    throw new Error("the sample ids have no id's shape");
  }
  return {
    id: BOOK,
    title: "Volume 6",
    kind: null,
    numbers: null,
    series: SERIES,
    seriesNumber: 1,
    seriesTitle: "Sample Series 04",
    isInLibrary: true,
  };
}

function damagedBook(): OpenedBook {
  return {
    ...place(),
    pages: [],
    startPage: 0,
    reading: { state: "notStarted" },
    kind: null,
    numbers: null,
    position: 6,
    previous: null,
    next: null,
    readingDirection: null,
    bookmarkedPages: null,
    damage: { promisedPages: 186, cause: "archiveEndsEarly" },
    secondsPerPage: null,
  };
}

async function onAndroid(size = PHONE): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform("android");
  document.documentElement.dataset.theme = "dark";
  document.documentElement.style.setProperty("--system-inset-top", "24px");
  document.documentElement.style.setProperty("--system-inset-bottom", "24px");
  await page.viewport(size.width, size.height);
}

async function bookProblem(
  kind: "missing" | "unreadable",
  wayBack = seriesWayBackOf(place()),
) {
  return render(BookProblem, {
    kind,
    place: kind === "missing" ? null : place(),
    wayBack,
    onBack: leavesNowhere,
    platform: "android",
    onShowFile: () => undefined,
  });
}

function drawn(element: Element | null | undefined): Element {
  if (element === null || element === undefined) {
    throw new Error("the problem screen drew no such part");
  }
  return element;
}

function boxOf(element: Element | null | undefined): DOMRect {
  return drawn(element).getBoundingClientRect();
}

function gapsBetween(elements: readonly Element[]): readonly number[] {
  return elements
    .slice(1)
    .map(
      (element, index) => boxOf(element).top - boxOf(elements[index]).bottom,
    );
}

function middleOf(first: Element, last: Element): number {
  return (boxOf(first).top + boxOf(last).bottom) / 2;
}

async function damaged(onShowFile?: () => void, book = damagedBook()) {
  if (book.damage === null) {
    throw new Error("the sample book is not damaged");
  }
  return render(DamagedBook, {
    book,
    damage: book.damage,
    platform: "android",
    onRead: () => undefined,
    onShowFile,
    wayBack: seriesWayBackOf(book),
    onBack: leavesNowhere,
  });
}

async function unsupported(shown = place()) {
  return render(UnsupportedBook, {
    place: shown,
    wayBack: seriesWayBackOf(place()),
    onBack: leavesNowhere,
    file: { name: "Volume 6.cbr", fileType: "cbr" },
    platform: "android",
    hideFilesLike: () => Promise.resolve({ status: "ok", data: "cbr" }),
    showFileType: () => Promise.resolve({ status: "ok", data: null }),
    onShowFile: undefined,
    notices: new Notices(),
  });
}

function metricsOf(element: Element): readonly string[] {
  const style = getComputedStyle(element);
  return [style.fontSize, style.lineHeight, style.fontWeight];
}

function sizeOf(element: Element): readonly number[] {
  const box = element.getBoundingClientRect();
  return [box.width, box.height];
}

const JOINING = "0190a3e4-0000-8000-8000-0000000000a5";

function joined() {
  const earlierSeries = seriesIdIn(JOINING);
  if (earlierSeries === undefined) {
    throw new Error("the sample id has no id's shape");
  }
  localStorage.setItem(`omnileaf.readerSettings.scope.${JOINING}`, "series");
  localStorage.setItem(
    `omnileaf.readerSettings.series.${JOINING}`,
    JSON.stringify({ controls: "matchApp" }),
  );
  return { earlierSeries: [earlierSeries] };
}

function controlsTheme(screen: Awaited<ReturnType<typeof unsupported>>) {
  return screen.getByRole("main").element().getAttribute("data-theme");
}

test("shows a damaged book's problem in the look set for the series that joined its own", async () => {
  await onAndroid();
  const before = controlsTheme(await damaged());
  document.body.replaceChildren();

  const screen = await damaged(undefined, { ...damagedBook(), ...joined() });

  expect([before, controlsTheme(screen)]).toEqual(["dark", null]);
});

test("shows an unsupported file in the look set for the series that joined its own", async () => {
  await onAndroid();
  const before = controlsTheme(await unsupported());
  document.body.replaceChildren();

  const screen = await unsupported({ ...place(), ...joined() });

  expect([before, controlsTheme(screen)]).toEqual(["dark", null]);
});

test("sets a damaged book's title as Android's 24px regular headline", async () => {
  await onAndroid();
  const screen = await damaged();

  const title = screen.getByRole("heading", { level: 1 }).element();

  expect(metricsOf(title)).toEqual(["24px", "32px", "400"]);
});

test("sets an unsupported file's title as Android's 24px regular headline", async () => {
  await onAndroid();
  const screen = await unsupported();

  const title = screen.getByRole("heading", { level: 1 }).element();

  expect(metricsOf(title)).toEqual(["24px", "32px", "400"]);
});

test("rings a problem's Material icon in a 56px circle", async () => {
  await onAndroid();
  const screen = await unsupported();

  const title = screen.getByRole("heading", { level: 1 }).element();
  const media = title.parentElement?.querySelector("[data-slot=empty-media]");
  const icon = media?.querySelector('[data-icon="file-x"]');

  if (
    media === undefined ||
    media === null ||
    icon === null ||
    icon === undefined
  ) {
    throw new Error("the problem drew no icon circle");
  }
  expect(sizeOf(media)).toEqual([56, 56]);
  expect(sizeOf(icon)).toEqual([28, 28]);
});

test("names the series in the top bar's 22px title beside the back arrow", async () => {
  await onAndroid();
  const screen = await unsupported();

  const series = screen.getByText("Sample Series 04").first().element();

  expect(metricsOf(series)).toEqual(["22px", "28px", "400"]);
  expect(getComputedStyle(series).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("keeps the series name at the breadcrumb's size on an Android tablet", async () => {
  await onAndroid(TABLET);
  const screen = await unsupported();

  const series = screen.getByText("Sample Series 04").first().element();

  expect(getComputedStyle(series).fontSize).toBe("14px");
});

test("draws a damaged book's notice on the warning fill", async () => {
  await onAndroid();
  await damaged();

  const notice = page.getByRole("alert").element();

  expect(getComputedStyle(notice).backgroundColor).toBe(
    resolvedColour("--warning-soft", "backgroundColor"),
  );
});

test("draws the file types as 32px chips with their outline inside the 16px padding", async () => {
  await onAndroid();
  const screen = await unsupported();

  const chip = screen.getByText("CBZ").element();
  const words = document.createRange();
  words.selectNodeContents(chip);

  expect(chip.getBoundingClientRect().height).toBe(32);
  expect(chip.getBoundingClientRect().width).toBeCloseTo(
    words.getBoundingClientRect().width + 32,
    1,
  );
  expect(getComputedStyle(chip).boxShadow).toContain(
    `${resolvedColour("--native-color-button-outline-edge", "color")} 0px 0px 0px 1px inset`,
  );
});

test("sets the quiet actions of a problem in the muted ink", async () => {
  await onAndroid();
  const screen = await unsupported();

  const hide = screen
    .getByRole("button", { name: "Hide files like this" })
    .element();

  expect(getComputedStyle(hide).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
});

test("sets a problem's content 16px in from the screen edge", async () => {
  await onAndroid();
  const screen = await unsupported();

  const title = screen.getByRole("heading", { level: 1 }).element();

  expect(title.getBoundingClientRect().left).toBe(16);
});

test("draws the back arrow in the foreground ink on an Android phone", async () => {
  await onAndroid();
  const screen = await unsupported();

  const back = screen.getByRole("link", { name: /^Back to / }).element();

  expect(getComputedStyle(back).color).toBe(
    resolvedColour("--foreground", "color"),
  );
});

test("keeps a problem's content inset on an Android tablet, its notice's title in the phone's weight", async () => {
  await onAndroid(TABLET);
  const screen = await damaged();

  const title = screen.getByRole("heading", { level: 1 }).element();
  const notice = page.getByRole("alert").element();
  const noticeTitle = notice.querySelector("[data-slot=alert-title]");
  const inset = title.closest("section")?.parentElement;

  if (noticeTitle === null || inset === null || inset === undefined) {
    throw new Error("the damaged book drew no notice title or content inset");
  }
  expect(getComputedStyle(inset).paddingInlineStart).toBe("24px");
  expect(getComputedStyle(noticeTitle).fontWeight).toBe("500");
});

test("sets a missing book's headline as an Android phone's 22px regular title", async () => {
  await onAndroid();
  const screen = await bookProblem("missing");

  const title = screen.getByRole("heading", { level: 1 }).element();

  expect(metricsOf(title)).toEqual(["22px", "28px", "400"]);
});

test("draws a missing book's icon as a plain 48px muted Material glyph", async () => {
  await onAndroid();
  const screen = await bookProblem("missing");

  const media = screen.container.querySelector("[data-slot=empty-media]");
  const icon = media?.querySelector('[data-icon="folder-search"]');

  if (media === null || icon === null || icon === undefined) {
    throw new Error("the problem drew no Material icon");
  }
  expect(sizeOf(icon)).toEqual([48, 48]);
  expect(getComputedStyle(media).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(icon).color).toBe(
    resolvedColour("--muted-foreground", "color"),
  );
});

test("spaces an unreadable book's icon, title, line and actions 16px apart", async () => {
  await onAndroid();
  const screen = await bookProblem("unreadable");

  const parts = [
    screen.container.querySelector("[data-slot=empty-media]"),
    screen.getByRole("heading", { level: 1 }).element(),
    screen.getByText("Its file may have moved, or be damaged.").element(),
    screen.getByRole("link", { name: "Back to the series" }).element(),
    screen.getByRole("button", { name: "Show the file" }).element(),
  ].map(drawn);

  expect(gapsBetween(parts)).toEqual([16, 16, 16, 16]);
});

test("sets a missing book's words 40px in from the screen edge", async () => {
  await onAndroid();
  const screen = await bookProblem("missing");

  const words = boxOf(screen.getByText(/^It may have been removed/).element());

  expect([words.left, words.width]).toEqual([40, 310]);
});

test("centres an unreadable book's message between the top bar and the screen's foot", async () => {
  await onAndroid();
  const screen = await bookProblem("unreadable");

  const icon = screen.container.querySelector("[data-slot=empty-media]");
  const show = screen.getByRole("button", { name: "Show the file" }).element();

  if (icon === null) {
    throw new Error("the problem drew no icon");
  }
  expect(middleOf(icon, show)).toBeCloseTo(442, 0);
});

test("draws a missing book's way back with the library's Material glyph at 20px", async () => {
  await onAndroid();
  const screen = await bookProblem("missing", seriesWayBackOf(null));

  const back = screen
    .getByRole("main")
    .getByRole("link", { name: "Back to the library" })
    .last();
  const icon = back.element().querySelector('[data-icon="library"]');

  expect(back.element().querySelector("svg")).toBeNull();
  expect(sizeOf(drawn(icon))).toEqual([20, 20]);
});

test("draws an unreadable book's way back with the Material arrow at 20px", async () => {
  await onAndroid();
  const screen = await bookProblem("unreadable");

  const back = screen
    .getByRole("main")
    .getByRole("link", { name: "Back to the series" })
    .element();

  expect(back.querySelector("svg")).toBeNull();
  expect(sizeOf(drawn(back.querySelector('[data-icon="arrow-left"]')))).toEqual(
    [20, 20],
  );
});

test("shows a damaged book's file from its Show the file button", async () => {
  await onAndroid();
  const onShowFile = vi.fn();
  const screen = await damaged(onShowFile);

  await screen.getByRole("button", { name: "Show the file" }).click();

  expect(onShowFile).toHaveBeenCalledOnce();
});

test("leaves a damaged book's Show the file out when its file has no library folder", async () => {
  await onAndroid();
  const screen = await damaged(undefined);

  expect(screen.getByText("Show the file").elements()).toHaveLength(0);
});

test("shows an unreadable book's file from its Show the file button", async () => {
  await onAndroid();
  const onShowFile = vi.fn();
  const screen = await render(BookProblem, {
    kind: "unreadable",
    place: place(),
    wayBack: seriesWayBackOf(place()),
    onBack: leavesNowhere,
    platform: "android",
    onShowFile,
  });

  await screen.getByRole("button", { name: "Show the file" }).click();

  expect(onShowFile).toHaveBeenCalledOnce();
});

test("draws a damaged book's actions with the Material icons on an Android phone", async () => {
  await onAndroid();
  const screen = await damaged(() => undefined);

  const read = screen.getByRole("button", { name: /^Read the \d+ pages/ });
  const show = screen.getByRole("button", { name: "Show the file" });

  expect(
    read.element().querySelector('[data-icon="book-open"]'),
  ).not.toBeNull();
  expect(
    show.element().querySelector('[data-icon="folder-open"]'),
  ).not.toBeNull();
  expect(read.element().querySelector("svg")).toBeNull();
  expect(show.element().querySelector("svg")).toBeNull();
  for (const icon of [read, show]) {
    const box = icon
      .element()
      .querySelector("[data-icon]")
      ?.getBoundingClientRect();
    expect([box?.width, box?.height]).toEqual([20, 20]);
  }
});

test("draws a damaged book's actions with the Material icons on an Android tablet", async () => {
  await onAndroid(TABLET);
  const screen = await damaged(() => undefined);

  const read = screen.getByRole("button", { name: /^Read the \d+ pages/ });

  expect(read.element().querySelector("svg")).toBeNull();
  expect(
    read.element().querySelector('[data-icon="book-open"]'),
  ).not.toBeNull();
});

test("draws an unreadable book's Show the file with the Material icon on an Android phone", async () => {
  await onAndroid();
  const screen = await render(BookProblem, {
    kind: "unreadable",
    place: place(),
    wayBack: seriesWayBackOf(place()),
    onBack: leavesNowhere,
    platform: "android",
    onShowFile: () => undefined,
  });

  const show = screen.getByRole("button", { name: "Show the file" }).element();

  expect(show.querySelector('[data-icon="folder-open"]')).not.toBeNull();
  expect(show.querySelector("svg")).toBeNull();
});

test("says a book isn't connected, with Find the folder first and Back to the series", async () => {
  await onAndroid();
  const found: string[] = [];
  const screen = await render(BookProblem, {
    kind: "notConnected",
    place: place(),
    wayBack: seriesWayBackOf(place()),
    onBack: leavesNowhere,
    platform: "android",
    onShowFile: () => undefined,
    onFind: () => found.push("find"),
  });

  const actions = [
    ...screen.container.querySelectorAll("main a, main button"),
  ].map((action) => action.textContent.trim());
  await screen.getByRole("button", { name: "Find the folder" }).click();

  await expect
    .element(screen.getByRole("heading", { name: "This book isn’t connected" }))
    .toBeVisible();
  await expect
    .element(
      screen.getByText(
        "Its folder or drive may be disconnected. Your reading progress is safe.",
      ),
    )
    .toBeVisible();
  expect({ actions: actions.slice(-2), found }).toEqual({
    actions: ["Find the folder", "Back to the series"],
    found: ["find"],
  });
});

test("draws the way back as a 40px button 8px in under the status bar, with the series 56px in", async () => {
  await onAndroid();
  const screen = await unsupported();

  const back = screen.getByRole("link", { name: /^Back to / }).element();
  const series = screen.getByText("Sample Series 04").first().element();

  expect(boxOf(back).toJSON()).toMatchObject({
    left: 8,
    top: 36,
    width: 40,
    height: 40,
  });
  expect(
    boxOf(series).left +
      Number.parseFloat(getComputedStyle(series).paddingLeft),
  ).toBe(56);
  expect(boxOf(series).top).toBe(42);
});

test("draws a damaged book's icon with the Material glyph", async () => {
  await onAndroid();
  const screen = await damaged();

  const title = screen.getByRole("heading", { level: 1 }).element();
  const media = title.parentElement?.querySelector("[data-slot=empty-media]");

  expect(media?.querySelector("svg")).toBeNull();
  expect(
    sizeOf(drawn(media?.querySelector('[data-icon="file-exclamation-point"]'))),
  ).toEqual([28, 28]);
});

test("spaces a damaged book's heading, count, notice and actions 20px apart", async () => {
  await onAndroid();
  const screen = await damaged(() => undefined);

  const title = screen.getByRole("heading", { level: 1 }).element();
  const parts = [
    title.parentElement,
    screen.getByText(/of its 186 pages can be read/).element(),
    page.getByRole("alert").element(),
    screen.getByRole("button", { name: /^Read the \d+ pages/ }).element()
      .parentElement,
  ].map(drawn);

  expect(gapsBetween(parts)).toEqual([20, 20, 20]);
});

test("centres a damaged book's message between the top bar and the screen's foot", async () => {
  await onAndroid();
  const screen = await damaged(() => undefined);

  const title = screen.getByRole("heading", { level: 1 }).element();
  const show = screen.getByRole("button", { name: "Show the file" }).element();

  expect(middleOf(drawn(title.parentElement), show)).toBeCloseTo(442, 0);
});

test("spaces an unsupported file's heading, words, card, actions and caption 20px apart", async () => {
  await onAndroid();
  const screen = await unsupported();

  const title = screen.getByRole("heading", { level: 1 }).element();
  const card = screen
    .getByText("Files Omnileaf opens")
    .element()
    .closest("[data-slot=card]");
  const parts = [
    title.parentElement,
    screen.getByText(/is a CBR file/).element(),
    card,
    screen.getByRole("button", { name: "Hide files like this" }).element()
      .parentElement,
    screen.getByText(/^Hiding keeps/).element(),
  ].map(drawn);

  expect(gapsBetween(parts)).toEqual([20, 20, 20, 20]);
});

test("sets the opened file types' title at medium weight with 16px chip padding", async () => {
  await onAndroid();
  const screen = await unsupported();

  const cardTitle = screen.getByText("Files Omnileaf opens").element();
  const chip = screen.getByText("CBZ").element();

  expect(getComputedStyle(cardTitle).fontWeight).toBe("500");
  expect(getComputedStyle(chip).paddingLeft).toBe("16px");
  expect(getComputedStyle(chip).paddingRight).toBe("16px");
});

test("draws an unsupported file's Hide files like this with the Material icon at 20px", async () => {
  await onAndroid();
  const screen = await unsupported();

  const hide = screen
    .getByRole("button", { name: "Hide files like this" })
    .element();

  expect(hide.querySelector("svg")).toBeNull();
  expect(sizeOf(drawn(hide.querySelector('[data-icon="eye-off"]')))).toEqual([
    20, 20,
  ]);
});

test("draws a missing book that still names its series with a 48px plain icon and the series in the back bar", async () => {
  await onAndroid();
  const screen = await render(BookProblem, {
    kind: "missing",
    place: place(),
    wayBack: seriesWayBackOf(place()),
    onBack: leavesNowhere,
    platform: "android",
    onShowFile: () => undefined,
  });

  const media = drawn(
    screen.container.querySelector("[data-slot=empty-media]"),
  );

  expect(sizeOf(media)).toEqual([48, 48]);
  expect(getComputedStyle(media).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  await expect
    .element(
      screen.getByRole("navigation").getByText("Sample Series 04").first(),
    )
    .toBeVisible();
});

function typeOf(element: Element): readonly string[] {
  const style = getComputedStyle(element);
  return [
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
  ];
}

const BODY_LARGE = ["16px", "24px", "400", "0.5px"];
const BODY_MEDIUM = ["14px", "20px", "400", "0.25px"];
const TITLE_MEDIUM = ["16px", "24px", "500", "0.15px"];
const TITLE_SMALL = ["14px", "20px", "500", "0.1px"];

test("sets a damaged book's words in Android's body and title type with their letter spacing", async () => {
  await onAndroid();
  const screen = await damaged();

  const notice = page.getByRole("alert").element();

  expect({
    count: typeOf(screen.getByText(/of its 186 pages can be read/).element()),
    noticeTitle: typeOf(drawn(notice.querySelector("[data-slot=alert-title]"))),
    noticeBody: typeOf(
      drawn(notice.querySelector("[data-slot=alert-description]")),
    ),
  }).toEqual({
    count: BODY_LARGE,
    noticeTitle: TITLE_SMALL,
    noticeBody: BODY_MEDIUM,
  });
});

test("sets an unsupported file's words in Android's body and title type with their letter spacing", async () => {
  await onAndroid();
  const screen = await unsupported();

  expect({
    words: typeOf(screen.getByText(/is a CBR file/).element()),
    cardTitle: typeOf(screen.getByText("Files Omnileaf opens").element()),
    notYet: typeOf(screen.getByText("Not yet: CBR and RAR files.").element()),
    caption: typeOf(screen.getByText(/^Hiding keeps/).element()),
  }).toEqual({
    words: BODY_LARGE,
    cardTitle: TITLE_MEDIUM,
    notYet: BODY_MEDIUM,
    caption: BODY_MEDIUM,
  });
});

test("sets a missing book's words in Android's body type with its letter spacing", async () => {
  await onAndroid();
  const screen = await bookProblem("missing");

  expect(
    typeOf(screen.getByText(/^It may have been removed/).element()),
  ).toEqual(BODY_MEDIUM);
});

test("fills an unsupported file's card with the highest surface container and no outline", async () => {
  await onAndroid();
  const screen = await unsupported();

  const card = drawn(
    screen
      .getByText("Files Omnileaf opens")
      .element()
      .closest("[data-slot=card]"),
  );

  expect([
    getComputedStyle(card).backgroundColor,
    getComputedStyle(card).borderTopWidth,
  ]).toEqual([
    resolvedColour("--android-container-highest", "backgroundColor"),
    "0px",
  ]);
});

test("the way back to the series points the way back goes right to left", async () => {
  await onAndroid();
  document.documentElement.dir = "rtl";
  const screen = await bookProblem("missing");
  const back = screen.getByRole("link", { name: "Back to the series" });
  const arrow = back.element().querySelector("svg, [data-icon]");

  expect(getComputedStyle(drawn(arrow)).scale).toBe("-1 1");
});
