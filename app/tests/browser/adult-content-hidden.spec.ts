import type { Locator, Page } from "@playwright/test";

import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  adding,
  folderScans,
  tellScansReplaced,
  tellScansTo,
} from "./fake-folder-scans.ts";
import { expect, test } from "./fixtures.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";

const ADULT_TITLE = "Sample Series 17";
const NORTHERN_SEA = "northern sea";
const READING_TAB = 1;
const ADULT_TITLES = /^Sample Series 1[37]$/u;
const CONTINUED_TITLE = "Sample Series 04";
const CHAPTER_OF_LONG_TITLE = /Letters from Across the Northern Sea/u;
const sample = freshSampleLibraryOn("linux");

const countingBackend: FakeBackend = {
  ...sample.backend,
  libraryView: async () => ({
    ...(await sample.backend.libraryView()),
    showsItemCounts: true,
  }),
};

test.use({ backend: countingBackend });

test.beforeEach(async ({ page }) => {
  sample.startAfresh();
  await serveSampleArt(page);
});

async function chooseTreatment(page: Page, treatment: string): Promise<void> {
  await page.goto("/settings/library/adult-content");
  const choice = page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: treatment, exact: true });
  await choice.click();
  await expect(choice).toBeChecked();
}

async function followInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((href) => {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    link.click();
    link.remove();
  }, path);
  await expect(page).toHaveURL((url) => url.pathname === path);
}

async function chooseTreatmentInApp(
  page: Page,
  treatment: string,
): Promise<void> {
  await followInApp(page, "/settings/library/adult-content");
  const choice = page
    .getByRole("radiogroup", { name: "18+ content" })
    .getByRole("radio", { name: treatment, exact: true });
  await choice.click();
  await expect(choice).toBeChecked();
  await followInApp(page, "/");
}

async function openLibrary(page: Page): Promise<Locator> {
  await page.goto("/");
  const series = page.getByRole("list", { name: "Series" });
  await expect(series).toBeVisible();
  return series;
}

function seriesCount(page: Page, count: number): Locator {
  return page.getByText(`${String(count)} series`, { exact: true }).first();
}

async function search(page: Page, text: string): Promise<Locator> {
  await page.goto("/search");
  await page.getByLabel("Search your library").first().fill(text);
  return page.getByRole("main").getByText(ADULT_TITLE, { exact: true });
}

function nothingMatches(page: Page, text: string): Locator {
  return page.getByRole("heading", { name: `Nothing matches “${text}”` });
}

async function historyTitles(page: Page): Promise<Locator> {
  await page.goto("/history");
  const main = page.getByRole("main");
  await expect(main.getByRole("listitem").first()).toBeVisible();
  return main.getByText(ADULT_TITLE, { exact: true });
}

test.describe("18+ content set to Hide", { tag: "@native" }, () => {
  test("leaves 18+ series out of the library and its count", async ({
    page,
  }) => {
    await openLibrary(page);
    await expect(seriesCount(page, 21)).toBeVisible();

    await chooseTreatment(page, "Hide");
    const series = await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(
      series.getByRole("link", { name: new RegExp(ADULT_TITLE, "u") }),
    ).toHaveCount(0);
  });

  test("leaves 18+ series out of search", async ({ page }) => {
    await expect(await search(page, ADULT_TITLE)).not.toHaveCount(0);

    await chooseTreatment(page, "Hide");

    await expect(await search(page, ADULT_TITLE)).toHaveCount(0);
    await expect(nothingMatches(page, ADULT_TITLE)).toBeVisible();
  });

  test("leaves the chapters of 18+ series out of search", async ({
    page,
    platform,
  }) => {
    test.skip(
      platform !== "android",
      "chapter titles are listed on Android phones and macOS",
    );
    await sample.backend.editSeriesDetails(sampleSeriesId(19), {
      title: null,
      people: null,
      tags: null,
      summary: null,
      isMarkedAdult: true,
    });
    await search(page, NORTHERN_SEA);
    await expect(page.getByText(/^Chapter titles · 1$/u)).toBeVisible();
    await expect(page.getByText(CHAPTER_OF_LONG_TITLE)).toBeVisible();

    await chooseTreatment(page, "Hide");
    await search(page, NORTHERN_SEA);

    await expect(nothingMatches(page, NORTHERN_SEA)).toBeVisible();
    await expect(page.getByText(CHAPTER_OF_LONG_TITLE)).toHaveCount(0);
  });

  test("leaves 18+ series out of History", async ({ page }) => {
    await expect(await historyTitles(page)).not.toHaveCount(0);

    await chooseTreatment(page, "Hide");

    await expect(await historyTitles(page)).toHaveCount(0);
  });

  test("brings 18+ series back once Show is chosen again, without reloading", async ({
    page,
  }) => {
    await openLibrary(page);
    await page.evaluate(() => {
      document.documentElement.dataset.loadedOnce = "yes";
    });
    await chooseTreatmentInApp(page, "Hide");
    await expect(seriesCount(page, 19)).toBeVisible();

    await chooseTreatmentInApp(page, "Show");

    await expect(seriesCount(page, 21)).toBeVisible();
    await expect(page.locator(":root")).toHaveAttribute(
      "data-loaded-once",
      "yes",
    );
  });
});

const ONLY_ADULT = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, adult: "only" },
} as const;

function adultOnlyChip(page: Page): Locator {
  return page.getByText("18+ only", { exact: true });
}

function filtersOnLabel(page: Page): Locator {
  return page.getByLabel(/filters? on$/u);
}

test.describe("a saved 18+ only filter", { tag: "@native" }, () => {
  test.beforeEach(async () => {
    await sample.backend.setLibraryListing(ONLY_ADULT);
  });

  for (const treatment of ["Show", "Blur covers"]) {
    test(`shows as an active filter under ${treatment}`, async ({ page }) => {
      await chooseTreatment(page, treatment);

      await openLibrary(page);

      await expect(seriesCount(page, 2)).toBeVisible();
      await expect(adultOnlyChip(page).first()).toBeVisible();
    });
  }

  test("is neither shown nor counted under Hide, and comes back under Show", async ({
    page,
  }) => {
    await chooseTreatment(page, "Hide");
    await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(adultOnlyChip(page)).toHaveCount(0);
    await expect(filtersOnLabel(page)).toHaveCount(0);
    await chooseTreatment(page, "Show");
    await openLibrary(page);
    await expect(seriesCount(page, 2)).toBeVisible();
    await expect(adultOnlyChip(page).first()).toBeVisible();
  });

  test("is neither shown nor counted in Screenshot mode", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });

    await openLibrary(page);

    await expect(seriesCount(page, 19)).toBeVisible();
    await expect(adultOnlyChip(page)).toHaveCount(0);
    await expect(filtersOnLabel(page)).toHaveCount(0);
  });
});

async function turnScreenshotMode(page: Page, isOn: boolean): Promise<void> {
  await page.goto("/settings/privacy/screenshot-mode");
  const turnedOn = page.getByRole("switch", {
    name: "Screenshot mode",
    exact: true,
  });
  if ((await turnedOn.isChecked()) !== isOn) {
    await turnedOn.click();
  }
  await expect(turnedOn).toBeChecked({ checked: isOn });
}

async function seenOffOnOff<T>(
  page: Page,
  seen: () => Promise<T>,
): Promise<{ readonly off: T; readonly on: T; readonly offAgain: T }> {
  const off = await seen();
  await turnScreenshotMode(page, true);
  const on = await seen();
  await turnScreenshotMode(page, false);
  return { off, on, offAgain: await seen() };
}

function adultTitles(page: Page): Locator {
  return page.getByRole("main").getByText(ADULT_TITLE, { exact: true });
}

function countLine(page: Page, text: RegExp): Locator {
  return page
    .getByRole("main")
    .getByRole("paragraph")
    .filter({ hasText: text });
}

function foundCount(page: Page): Locator {
  return page.getByText(/^\d+ series found$/u);
}

async function adultTitlesShown(page: Page): Promise<number> {
  return adultTitles(page).count();
}

test.describe("Screenshot mode on", { tag: "@native" }, () => {
  test("leaves 18+ series out of search and its count, and brings them back once off", async ({
    page,
  }) => {
    const seen = await seenOffOnOff(page, async () => {
      await search(page, "Sample Series 1");
      await expect(foundCount(page)).toHaveCount(1);
      return {
        titles: await adultTitlesShown(page),
        count: await foundCount(page).textContent(),
      };
    });

    expect(seen).toEqual({
      off: { titles: 1, count: "9 series found" },
      on: { titles: 0, count: "7 series found" },
      offAgain: { titles: 1, count: "9 series found" },
    });
  });

  test("leaves 18+ series out of History, and brings them back once off", async ({
    page,
  }) => {
    const seen = await seenOffOnOff(page, async () => {
      await historyTitles(page);
      return adultTitlesShown(page);
    });

    expect(seen).toEqual({ off: 1, on: 0, offAgain: 1 });
  });
});

test.describe(
  "Screenshot mode on, with the Continue reading row",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...countingBackend,
        libraryView: async () => ({
          ...(await sample.backend.libraryView()),
          showsContinueRow: true,
        }),
      },
    });

    test("leaves 18+ series out of Continue reading, and brings them back once off", async ({
      page,
    }) => {
      await sample.backend.editSeriesDetails(sampleSeriesId(4), {
        title: null,
        people: null,
        tags: null,
        summary: null,
        isMarkedAdult: true,
      });
      const seen = await seenOffOnOff(page, async () => {
        await openLibrary(page);
        const row = page.getByRole("region", { name: "Continue reading" });
        await expect(row.getByRole("listitem").first()).toBeVisible();
        return {
          names: await row.getByText(CONTINUED_TITLE).count(),
          covers: await row
            .getByRole("img", { name: new RegExp(CONTINUED_TITLE, "u") })
            .count(),
          links: await row
            .getByRole("link", { name: new RegExp(CONTINUED_TITLE, "u") })
            .count(),
        };
      });

      expect(seen.on).toEqual({ names: 0, covers: 0, links: 0 });
      expect(seen.off.links).toBeGreaterThan(0);
      expect(seen.offAgain).toEqual(seen.off);
    });
  },
);

test.describe(
  "Screenshot mode on, on a category's tab",
  { tag: "@native" },
  () => {
    test("leaves 18+ series out of the tab's count, and brings them back once off", async ({
      page,
    }) => {
      const seen = await seenOffOnOff(page, async () => {
        await openLibrary(page);
        const tab = page.getByRole("tab").nth(READING_TAB);
        const name = await tab.textContent();
        await tab.click();
        const series = page.getByRole("list", { name: "Series" });
        await expect(series.getByRole("listitem").first()).toBeVisible();
        const counted = countLine(page, /^\d+ series$/u);
        await expect(counted).toHaveCount(1);
        return {
          count: Number.parseInt((await counted.textContent()) ?? "", 10),
          adult: await series.getByText(ADULT_TITLES).count(),
          name,
        };
      });

      expect(seen.off.name).toBe("Reading");
      expect(seen.on).toMatchObject({
        count: seen.off.count - seen.off.adult,
        adult: 0,
      });
      expect(seen.off.adult).toBeGreaterThan(0);
      expect(seen.offAgain).toEqual(seen.off);
    });
  },
);

const missingSample = freshSampleLibraryOn("linux", { missing: "folder" });

test.describe(
  "Screenshot mode on, with a folder missing",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...missingSample.backend,
        libraryView: async () => ({
          ...(await missingSample.backend.libraryView()),
          showsItemCounts: true,
        }),
      },
    });

    test.beforeEach(() => {
      missingSample.startAfresh();
    });

    async function missingCounts(page: Page) {
      await openLibrary(page);
      const card = page.getByText(
        /^Its folder or drive may be disconnected\./u,
      );
      await expect(card).toBeVisible();
      return {
        card: await card.textContent(),
        total: await countLine(
          page,
          /^\d+ series( · \d+ hidden)?$/u,
        ).allTextContents(),
      };
    }

    const COUNTED = {
      card: "Its folder or drive may be disconnected. 6 series are hidden until it’s back. Your reading progress is safe.",
      total: ["15 series · 6 hidden"],
    };
    const UNCOUNTED_CARD =
      "Its folder or drive may be disconnected. Your reading progress is safe.";

    test("words the folder's card and the total without a count, and counts again once off", async ({
      page,
    }) => {
      const seen = await seenOffOnOff(page, () => missingCounts(page));

      expect(seen).toEqual({
        off: COUNTED,
        on: { card: UNCOUNTED_CARD, total: ["13 series"] },
        offAgain: COUNTED,
      });
    });

    test("words them without a count under Hide too, leaving out series rated 18+", async ({
      page,
    }) => {
      const seen = [];
      for (const countsAgeRatings of [true, false]) {
        await missingSample.backend.setLibraryAdultContent({
          treatment: "hide",
          countsAgeRatings,
        });
        seen.push(await missingCounts(page));
      }

      expect(seen).toEqual([
        { card: UNCOUNTED_CARD, total: ["13 series"] },
        { card: UNCOUNTED_CARD, total: ["15 series"] },
      ]);
    });

    test("keeps the counted wording under Blur covers", async ({ page }) => {
      await missingSample.backend.setLibraryAdultContent({
        treatment: "blur",
        countsAgeRatings: true,
      });

      expect(await missingCounts(page)).toEqual(COUNTED);
    });
  },
);

interface FolderWords {
  readonly card: string;
  readonly attention: string;
}

const FOLDER_CASES: readonly {
  readonly name: string;
  readonly asked: Readonly<Record<string, string>>;
  readonly showsAnyway: boolean;
  readonly counted: FolderWords;
  readonly uncounted: FolderWords;
}[] = [
  {
    name: "a folder on a disconnected drive",
    asked: { missing: "drive" },
    showsAnyway: false,
    counted: {
      card: "Connect it to see its 6 series again. Your reading progress is safe.",
      attention: "6 series hidden until it’s back",
    },
    uncounted: {
      card: "Connect it to see its series again. Your reading progress is safe.",
      attention: "Hidden until it’s back",
    },
  },
  {
    name: "a missing folder shown anyway",
    asked: { missing: "folder" },
    showsAnyway: true,
    counted: {
      card: "6 series from it are shown, but can’t be opened until it’s back. Your reading progress is safe.",
      attention: "6 series can’t be opened until it’s back",
    },
    uncounted: {
      card: "Its series can’t be opened until it’s back. Your reading progress is safe.",
      attention: "Can’t be opened until it’s back",
    },
  },
];

async function attentionDetail(
  page: Page,
  details: readonly string[],
): Promise<string> {
  const opener = page.getByRole("button", { name: /^Needs attention/u });
  if ((await opener.count()) === 0) {
    await page.goto("/settings");
  }
  await opener.first().click();
  const list = page.getByRole("dialog", { name: "Needs attention" });
  await expect(list).toBeVisible();
  const detail = list.getByText(
    new RegExp(`^(?:${details.map(RegExp.escape).join("|")})$`, "u"),
  );
  await expect(detail).toHaveCount(1);
  const text = (await detail.textContent()) ?? "";
  await page.keyboard.press("Escape");
  return text;
}

for (const folderCase of FOLDER_CASES) {
  const sampled = freshSampleLibraryOn("linux", folderCase.asked);

  test.describe(
    `18+ left out, with ${folderCase.name}`,
    { tag: "@native" },
    () => {
      test.use({ backend: sampled.backend });

      test.beforeEach(({ platform }) => {
        test.skip(
          folderCase.showsAnyway &&
            platform !== "android" &&
            platform !== "ios",
          "the desktop closes the card once its series are shown",
        );
        sampled.startAfresh();
      });

      async function folderWords(page: Page): Promise<FolderWords> {
        await openLibrary(page);
        if (folderCase.showsAnyway) {
          await page.getByRole("button", { name: "Show them anyway" }).click();
          await expect(
            page.getByRole("button", { name: "Hide them again" }),
          ).toBeVisible();
        }
        const body = page
          .getByText(/Your reading progress is safe\.$/u)
          .filter({ visible: true })
          .first();
        await expect(body).toBeVisible();
        const card = (await body.textContent()) ?? "";
        if (folderCase.showsAnyway) {
          await openLibrary(page);
        }
        const words = {
          card,
          attention: await attentionDetail(page, [
            folderCase.counted.attention,
            folderCase.uncounted.attention,
          ]),
        };
        for (const {
          folder,
        } of await sampled.backend.missingLibraryFolders()) {
          await sampled.backend.showMissingLibraryFolder(folder.id, false);
        }
        return words;
      }

      test("says no count in Screenshot mode, and counts again once off", async ({
        page,
      }) => {
        const seen = await seenOffOnOff(page, () => folderWords(page));

        expect(seen).toEqual({
          off: folderCase.counted,
          on: folderCase.uncounted,
          offAgain: folderCase.counted,
        });
      });

      test("says no count under Hide, and counts again under Show", async ({
        page,
      }) => {
        const seen = [];
        for (const treatment of ["hide", "show"] as const) {
          await sampled.backend.setLibraryAdultContent({
            treatment,
            countsAgeRatings: true,
          });
          seen.push(await folderWords(page));
        }

        expect(seen).toEqual([folderCase.uncounted, folderCase.counted]);
      });
    },
  );
}

const scanning = freshSampleLibraryOn("linux", { rescan: "changes" });
const ADDED_BOOKS = 3;
const counting = freshSampleLibraryOn("linux", { folders: "counting" });

interface ScanWords {
  readonly rescan: string;
  readonly added: string;
}

const COUNTED_SCAN: ScanWords = {
  rescan: "Rescanned {folder}. 2 books added. 1 book updated. 1 book removed.",
  added: "Added 3 books from {folder}",
};

const UNCOUNTED_SCAN: ScanWords = {
  rescan: "Rescanned {folder}. Books added. Books updated. Books removed.",
  added: "Added books from {folder}",
};

const FOLDER_NAME = /Sample Comics|Folder \d+/gu;

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
}

function unnamed(text: string): string {
  return oneLine(text).replaceAll(FOLDER_NAME, "{folder}");
}

function foldersOf(page: Page): Locator {
  return page.getByRole("region", { name: "Folders" });
}

async function tellScans(page: Page, backend: FakeBackend): Promise<void> {
  await emitFakeEvent(
    page,
    "folder-scans-replaced",
    await backend.libraryFolderScans(),
  );
}

async function scanWords(page: Page): Promise<ScanWords> {
  await page.goto("/settings/library");
  const folders = foldersOf(page);

  await folders.getByRole("button", { name: /^Rescan /u }).click();
  await tellScans(page, scanning.backend);
  const rescan = folders.getByText(/^Rescanned /u).locator("..");
  await expect(rescan).toBeVisible();

  await folders.getByRole("button", { name: "Add a folder" }).click();
  const added = page.getByText(/^Added .*books? from /u).first();
  await expect(added).toBeVisible();

  return {
    rescan: unnamed(await rescan.innerText()),
    added: unnamed((await added.textContent()) ?? ""),
  };
}

async function countingWords(page: Page): Promise<string> {
  await page.goto("/settings/library");
  const row = foldersOf(page)
    .getByRole("listitem")
    .filter({ hasText: "Counting…" });
  await expect(row).toBeVisible();
  return (
    /Counting…[^·]*/u.exec(oneLine(await row.innerText()))?.[0] ?? ""
  ).trim();
}

const leftOut = { screenshotMode: false, hidden: false };
const FOUND_SO_FAR = 812;
const HELD_FOLDER = "Sample Extras";
let heldAdd: PromiseWithResolvers<undefined> | undefined;

const scanningBackend: FakeBackend = {
  ...scanning.backend,
  setScreenshotMode: async (on) => {
    leftOut.screenshotMode = on;
    await tellScansReplaced();
    return scanning.backend.setScreenshotMode(on);
  },
  setLibraryAdultContent: async (chosen) => {
    leftOut.hidden = chosen.treatment === "hide";
    await tellScansReplaced();
    return scanning.backend.setLibraryAdultContent(chosen);
  },
};

const HIDE_EVERY_18_PLUS = {
  treatment: "hide",
  countsAgeRatings: true,
} as const;

function scanNumbers(page: Page): Locator {
  return page.getByText(/\d+ so far|\d+ books? from /u);
}

test.describe(
  "a scan while 18+ series are left out",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...scanningBackend,
        addLibraryFolder: adding(async (report) => {
          const held = heldAdd;
          if (held !== undefined) {
            await report({
              stage: "adding",
              name: HELD_FOLDER,
              location: `/media/${HELD_FOLDER}`,
            });
            await report({ stage: "finding", found: FOUND_SO_FAR });
            await held.promise;
          }
          return {
            name: held === undefined ? "Sample Comics" : HELD_FOLDER,
            series: 1,
            books: ADDED_BOOKS,
            unreadableBooks: 0,
            unsupportedBooks: 0,
            unreadableFolders: 0,
          };
        }),
      },
    });

    test.beforeEach(({ page }) => {
      scanning.startAfresh();
      tellScansTo(page);
      leftOut.screenshotMode = false;
      leftOut.hidden = false;
      folderScans.leaveCountsOutWhile(
        () => leftOut.screenshotMode || leftOut.hidden,
      );
    });

    test.afterEach(() => {
      heldAdd?.resolve(undefined);
      heldAdd = undefined;
      folderScans.leaveCountsOutWhile(() => false);
    });

    test("takes the count off a notice still counting once Hide is turned on", async ({
      page,
    }) => {
      heldAdd = Promise.withResolvers<undefined>();
      await page.goto("/settings/library");
      await foldersOf(page)
        .getByRole("button", { name: "Add a folder" })
        .click();
      await expect(page.getByText(/812 so far/u).first()).toBeVisible();

      await scanningBackend.setLibraryAdultContent(HIDE_EVERY_18_PLUS);

      await expect(scanNumbers(page)).toHaveCount(0);
      heldAdd.resolve(undefined);
      await expect(
        page.getByText(`Added books from ${HELD_FOLDER}`, { exact: true }),
      ).toBeVisible();
      await expect(scanNumbers(page)).toHaveCount(0);
    });

    for (const { mode, turnOn } of [
      {
        mode: "Hide",
        turnOn: () =>
          scanningBackend.setLibraryAdultContent(HIDE_EVERY_18_PLUS),
      },
      {
        mode: "Screenshot mode",
        turnOn: () => scanningBackend.setScreenshotMode(true),
      },
    ]) {
      test(`leaves no count on an earlier add's card once ${mode} is turned on while a later add runs`, async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const addFolder = foldersOf(page).getByRole("button", {
          name: "Add a folder",
        });
        await addFolder.click();
        await expect(
          page.getByText("Added 3 books from Sample Comics", { exact: true }),
        ).toBeVisible();
        heldAdd = Promise.withResolvers<undefined>();
        await addFolder.click();
        await expect(page.getByText(/812 so far/u).first()).toBeVisible();

        await turnOn();

        await expect(scanNumbers(page)).toHaveCount(0);
        await expect(page.getByText(/\d+ books? from /u)).toHaveCount(0);
      });
    }

    test("takes the count off a result already shown once Hide is turned on", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      await foldersOf(page)
        .getByRole("button", { name: "Add a folder" })
        .click();
      await expect(
        page.getByText("Added 3 books from Sample Comics", { exact: true }),
      ).toBeVisible();

      await scanningBackend.setLibraryAdultContent(HIDE_EVERY_18_PLUS);

      await expect(
        page.getByText("Added books from Sample Comics", { exact: true }),
      ).toBeVisible();
      await expect(scanNumbers(page)).toHaveCount(0);
    });

    test("counts nothing it added or changed in Screenshot mode, and counts again once off", async ({
      page,
    }) => {
      const seen = await seenOffOnOff(page, () => scanWords(page));

      expect(seen).toEqual({
        off: COUNTED_SCAN,
        on: UNCOUNTED_SCAN,
        offAgain: COUNTED_SCAN,
      });
    });

    test("counts nothing it added or changed under Hide, and counts again under Show", async ({
      page,
    }) => {
      const seen = [];
      for (const treatment of ["hide", "show"] as const) {
        await scanningBackend.setLibraryAdultContent({
          treatment,
          countsAgeRatings: true,
        });
        seen.push(await scanWords(page));
      }

      expect(seen).toEqual([UNCOUNTED_SCAN, COUNTED_SCAN]);
    });
  },
);

test.describe(
  "a folder being counted while 18+ series are left out",
  { tag: "@native" },
  () => {
    test.use({ backend: counting.backend });

    test.beforeEach(() => {
      counting.startAfresh();
    });

    const COUNTED = "Counting… 38 so far";
    const UNCOUNTED = "Counting…";

    test("says it is counting without a number in Screenshot mode, and counts again once off", async ({
      page,
    }) => {
      const seen = await seenOffOnOff(page, () => countingWords(page));

      expect(seen).toEqual({ off: COUNTED, on: UNCOUNTED, offAgain: COUNTED });
    });

    test("says it is counting without a number under Hide, and counts again under Show", async ({
      page,
    }) => {
      const seen = [];
      for (const treatment of ["hide", "show"] as const) {
        await counting.backend.setLibraryAdultContent({
          treatment,
          countsAgeRatings: true,
        });
        seen.push(await countingWords(page));
      }

      expect(seen).toEqual([UNCOUNTED, COUNTED]);
    });
  },
);

test.describe("Backups while 18+ series are hidden", { tag: "@native" }, () => {
  const hiding = freshSampleLibraryOn("android", { backups: "trimmed" });
  test.use({ backend: hiding.backend });

  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Backups are on Android phones only");
    hiding.startAfresh();
    await serveSampleArt(page);
    await hiding.backend.setLibraryAdultContent({
      treatment: "hide",
      countsAgeRatings: true,
    });
  });

  test("tell no count of what a backup holds or of the history it left out", async ({
    page,
  }) => {
    await page.goto("/settings/backups");

    await expect(
      page.getByText(/^The last backup left out reading from before /u),
    ).toBeVisible();
    await page.getByRole("button", { name: "Restore…" }).click();
    await expect(page.getByRole("alertdialog")).toContainText(
      "Progress, bookmarks, history, categories and tags",
    );
  });
});
