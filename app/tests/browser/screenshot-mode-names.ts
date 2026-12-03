import type { Page } from "@playwright/test";

import {
  LONG_TITLE,
  sampleLibrary,
} from "../../src/lib/sample-library/sample-library.ts";
import type { Platform } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect } from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const SAMPLE = sampleLibrary("present");
const SAMPLE_FOLDER = "Sample Comics";
const SAMPLE_FOLDER_PLACE = "/media/Sample Comics";
const SAMPLE_CATEGORY = "Sample Category";
const SAMPLE_SHARE_FOLDER = "Sample Share Folder";
const SAMPLE_SERVER = "sample-share-server";
const SAMPLE_SHARE_FOLDER_ID = "5a4d1e00-0000-4000-8002-0000000000aa";
const STRUCTURAL_BOOK_NAME = /^(?:(?:Volume|Chapter) \d+(?: · )?)+/;
const COVER_PATH = /thumb\/v\d|__sample-library__/;
const SCREENSHOT_MODE_ON = JSON.stringify({ activity: { kind: "on" } });
const SCROLL_STEPS = 12;
export const SCREENSHOT_MODE_SHORTCUT = "Control+Shift+H";

function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wholeWords(text: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`,
    "u",
  );
}

function distinct(names: readonly string[]): string[] {
  return [...new Set(names)].filter((name) => name !== "");
}

function namedPartOf(bookTitle: string): string {
  return bookTitle.replace(STRUCTURAL_BOOK_NAME, "");
}

export const REAL_NAMES: readonly RegExp[] = [
  /Sample Series \d+/,
  wholeWords(LONG_TITLE),
  wholeWords(SAMPLE_FOLDER),
  wholeWords(SAMPLE_FOLDER_PLACE),
  new RegExp(`${SAMPLE_CATEGORY} [\\w-]+`),
  wholeWords(SAMPLE_SHARE_FOLDER),
  wholeWords(SAMPLE_SERVER),
  ...distinct(
    SAMPLE.flatMap((series) => [
      ...series.creators.map(({ name }) => name),
      ...(series.summary === undefined ? [] : [series.summary]),
      ...series.books.map(({ title }) => namedPartOf(title)),
    ]),
  ).map(wholeWords),
];

export const REAL_TAGS: readonly RegExp[] = distinct(
  SAMPLE.flatMap((series) => series.tags),
).map(wholeWords);

interface Shown {
  readonly words: string;
  readonly coverUrls: readonly string[];
}

function shownOnPage(): Shown {
  const decoded = (value: string): string => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const elements = [...document.querySelectorAll("*")];
  const isCreatorAddress = ({ name, value }: Attr): boolean =>
    name === "href" && value.includes("/creator/");
  const attributes = elements.flatMap((element) =>
    [...element.attributes]
      .filter((attribute) => !isCreatorAddress(attribute))
      .map(({ value }) => decoded(value)),
  );
  const backgrounds = elements
    .map((element) => getComputedStyle(element).backgroundImage)
    .filter((image) => image.includes("url("));
  const images = [...document.querySelectorAll("img, source")].flatMap(
    (image) => [
      image.getAttribute("src") ?? "",
      image.getAttribute("srcset") ?? "",
    ],
  );
  return {
    words: [
      document.title,
      document.body.innerText,
      document.body.textContent,
      ...attributes,
    ].join("\n"),
    coverUrls: [...backgrounds, ...images].filter(
      (url) => url !== "" && !url.includes("data:"),
    ),
  };
}

export async function expectNothingReal(
  page: Page,
  where: string,
  names: readonly RegExp[],
): Promise<void> {
  const shown = await page.evaluate(shownOnPage);
  const leaks = names
    .filter((name) => name.test(shown.words))
    .map((name) => {
      const at = shown.words.search(name);
      return `${String(name)} in "${shown.words.slice(Math.max(0, at - 40), at + 40)}"`;
    });
  const coverPaths = COVER_PATH.test(shown.words) ? ["a cover path"] : [];
  expect([...leaks, ...coverPaths, ...shown.coverUrls], where).toEqual([]);
}

export async function walkDown(
  page: Page,
  where: string,
  names: readonly RegExp[],
): Promise<void> {
  for (let step = 0; step <= SCROLL_STEPS; step += 1) {
    await expectNothingReal(page, `${where}, step ${String(step)}`, names);
    const isAtEnd = await page.evaluate(() => {
      const scroller =
        [...document.querySelectorAll("main, main *")].find(
          (element) =>
            element.scrollHeight > element.clientHeight + 1 &&
            ["auto", "scroll"].includes(getComputedStyle(element).overflowY),
        ) ?? document.scrollingElement;
      if (scroller === null) {
        return true;
      }
      const before = scroller.scrollTop;
      scroller.scrollTop = before + scroller.clientHeight * 0.8;
      return scroller.scrollTop === before;
    });
    if (isAtEnd) {
      return;
    }
    await page.evaluate(
      () =>
        new Promise((settled) =>
          requestAnimationFrame(() => requestAnimationFrame(settled)),
        ),
    );
  }
}

export function coverRequestsOf(page: Page): readonly string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (COVER_PATH.test(request.url())) {
      asked.push(request.url());
    }
  });
  return asked;
}

export async function turnOnScreenshotMode(page: Page): Promise<void> {
  await page.addInitScript((stored) => {
    window.localStorage.setItem("omnileaf.screenshotMode", stored);
  }, SCREENSHOT_MODE_ON);
}

export async function shownCoverCount(page: Page): Promise<number> {
  return (await page.evaluate(shownOnPage)).coverUrls.length;
}

interface WireCategory {
  readonly id: string;
  readonly name: string;
}

function sampleCategory({ id }: WireCategory): WireCategory {
  return { id, name: `${SAMPLE_CATEGORY} ${id}` };
}

export function withSampleCategoryNames(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    libraryCategories: async () =>
      (await backend.libraryCategories()).map(sampleCategory),
    seriesLabels: async (series) => {
      const labels = await backend.seriesLabels(series);
      return {
        ...labels,
        categories: labels.categories.map(({ category, holding }) => ({
          category: sampleCategory(category),
          holding,
        })),
      };
    },
  };
}

type WireMissingFolder = Awaited<
  ReturnType<FakeBackend["missingLibraryFolders"]>
>[number];

export const MISSING_SHARE_FOLDER: WireMissingFolder = {
  folder: {
    id: SAMPLE_SHARE_FOLDER_ID,
    kind: "linked",
    name: SAMPLE_SHARE_FOLDER,
    location: `${SAMPLE_SERVER} › ${SAMPLE_SHARE_FOLDER}`,
    isAvailable: false,
  },
  problem: {
    kind: "shareUnreachable",
    share: {
      server: SAMPLE_SERVER,
      name: `${SAMPLE_SERVER}/${SAMPLE_SHARE_FOLDER}`,
    },
  },
  hiddenSeries: 3,
  isShownAnyway: false,
};

export async function openLibrary(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Library" }),
  ).toBeVisible();
  await expect(page.getByText(/Series \d{2,3}/).first()).toBeVisible();
}

export async function openTheShareSheet(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Choose it again" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

export function backendOn(platform: Platform): FakeBackend {
  return withSampleCategoryNames(sampleLibraryOn(platform));
}

export function backendMissingAShare(platform: Platform): FakeBackend {
  return {
    ...backendOn(platform),
    missingLibraryFolders: () => [MISSING_SHARE_FOLDER],
  };
}
