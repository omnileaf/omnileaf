import type { Locator, Page } from "@playwright/test";

import type { CreditRole } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, emitFakeEvent } from "./fake-backend.ts";
import {
  expect,
  framesPassed,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const SERIES = `/series/${SERIES_ID}`;
const EDIT = `${SERIES}/edit`;
const AUTHOR = "Gale Rowan";
const YEAR = 2019;
const UNREAD = { state: "notStarted" } as const;
const ROLES: CreditRole[] = ["writer", "penciller"];
const CREATOR = { name: AUTHOR, roles: ROLES, seriesCount: 2 };
const SUMMARY =
  "A lighthouse keeper spends a winter at the harbour gate, writing letters to a sister across the northern sea.";
const RELATED = {
  id: "0190a3e4-0000-8000-8000-0000000000a9",
  localNumber: 9,
  title: "Ledger",
  cover: null,
  bookCount: 1,
  readCount: 0,
  reason: { kind: "sameWriter" },
  isAdult: false,
} as const;
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [{ name: AUTHOR, roles: ROLES }], edited: null },
  tags: { fromFile: [], edited: null },
  summary: { fromFile: null, edited: null },
  year: { fromFile: YEAR, source: "folderName" },
  language: null,
  isMarkedAdult: false,
  isRatedAdult: false,
} as const;
const catalog = new FakeShelf([UNREAD], {
  creators: [CREATOR],
  format: "Manga",
}).backend();

const withDetails = {
  ...catalog,
  seriesOverview: async (id: string) => ({
    ...(await catalog.seriesOverview(id)),
    year: YEAR,
  }),
  keepsDetailEdits: () => true,
  seriesDetails: () => ({
    ...DETAILS,
    people: { fromFile: [...DETAILS.people.fromFile], edited: null },
    tags: { fromFile: [], edited: null },
  }),
  creatorSeries: () => [
    {
      id: SERIES_ID,
      localNumber: 1,
      title: SERIES_TITLE,
      cover: null,
      roles: [...CREATOR.roles],
    },
  ],
};

function about(page: Page): Locator {
  return page.getByRole("region", { name: "About this series" });
}

function detailFor(page: Page, term: string): Locator {
  return about(page)
    .locator("dl > div")
    .filter({
      has: page.getByRole("term").filter({ hasText: term }),
    });
}

async function useScreenshotStandIns(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      "omnileaf.screenshotMode",
      JSON.stringify({ activity: { kind: "on" } }),
    );
  });
}

async function openDetails(page: Page): Promise<void> {
  await page.goto(SERIES);
  await about(page)
    .getByRole("button", { name: "Details", exact: true })
    .click();
}

test.describe("Details on an Android Series page", { tag: "@native" }, () => {
  test.use({ backend: withDetails });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's Series details");
  });

  for (const [appScale, systemZoom] of [
    [1, 100],
    [1, 130],
    [LARGEST_TEXT_SCALE, 100],
  ] as const) {
    const shownScale = (appScale * systemZoom) / 100;

    test.describe(`at ${String(shownScale)}x text`, () => {
      test.use({
        backend: {
          ...withDetails,
          seriesOverview: async (id) => ({
            ...(await withDetails.seriesOverview(id)),
            related: [RELATED],
            summary: SUMMARY,
          }),
          watchSystemFontScale: async (channel) => {
            await channel.send(systemZoom);
            return null;
          },
        },
      });

      test("scales Series tracking and keeps expanded text within its rows", async ({
        page,
      }) => {
        await page.setViewportSize({ width: 320, height: 740 });
        await setTextScale(page, appScale);
        await openDetails(page);
        await page.addStyleTag({
          content: `html { text-size-adjust: ${String(systemZoom)}%; }`,
        });
        await expect(page.locator("html")).toHaveCSS(
          "--shown-text-scale",
          String(shownScale),
        );
        await about(page)
          .getByRole("button", { name: "More", exact: true })
          .click();

        const year = detailFor(page, "Year");
        const story = detailFor(page, "Story");
        const source = story.getByText("From the files (ComicInfo.xml)");
        const summary = about(page).getByText(SUMMARY, { exact: true });
        const related = page.getByRole("region", {
          name: "Also in your library",
        });

        await expect(year.getByRole("definition")).toHaveCSS(
          "letter-spacing",
          `${String(0.25 * shownScale)}px`,
        );
        for (const [text, tracking] of [
          [year.getByRole("term"), 0.5],
          [source, 0.4],
          [summary, 0.5],
          [related.getByText(RELATED.title, { exact: true }), 0.25],
          [related.getByText("Not started", { exact: true }), 0.4],
          [about(page).getByRole("button", { name: "Edit details" }), 0.1],
        ] as const) {
          await expect(text).toHaveCSS(
            "letter-spacing",
            `${String(tracking * shownScale)}px`,
          );
        }
        await expect(page.getByRole("heading", { level: 1 })).toHaveCSS(
          "letter-spacing",
          "normal",
        );
        if (appScale === LARGEST_TEXT_SCALE) {
          for (const text of [source, summary]) {
            const { content, lines, overflow } = await text.evaluate(
              (element) => {
                const range = document.createRange();
                range.selectNodeContents(element.lastChild ?? element);
                const bounds = element.getBoundingClientRect();
                const rects = [...range.getClientRects()];
                return {
                  content: element.textContent,
                  lines: new Set(rects.map((rect) => rect.top)).size,
                  overflow: Math.max(
                    element.scrollHeight - element.clientHeight,
                    ...rects.flatMap((rect) => [
                      bounds.left - rect.left,
                      rect.right - bounds.right,
                    ]),
                  ),
                };
              },
            );
            expect(lines, content).toBeGreaterThan(1);
            expect(overflow, content).toBeLessThanOrEqual(0);
          }
        }
      });
    });
  }

  test("orders Details with Year before the credits and explains known sources", async ({
    page,
  }) => {
    await openDetails(page);

    await expect(about(page).getByRole("term")).toHaveText([
      "Title",
      "Year",
      "Story",
      "Art",
      "Format",
    ]);
    await expect(detailFor(page, "Year")).toHaveText(
      /2019.*From the folder name/s,
    );
    await expect(detailFor(page, "Story")).toContainText(
      "From the files (ComicInfo.xml)",
    );
    await expect(detailFor(page, "Format")).toHaveText("Format Manga", {
      useInnerText: true,
    });
  });

  test("edits from Details using the Series editor and returns with Back", async ({
    page,
  }) => {
    await openDetails(page);

    await about(page)
      .getByRole("button", { name: "Edit details", exact: true })
      .click();

    await expect(page).toHaveURL(new RegExp(`${EDIT}$`));
    await expect(
      page.getByRole("heading", { name: "Edit details", exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${SERIES}$`));
    await expect(
      page.getByRole("heading", { name: SERIES_TITLE, exact: true }),
    ).toBeVisible();
  });

  test("keeps Details inline and follows the creator link and its way back at 200% text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openDetails(page);

    const trigger = about(page).getByRole("button", {
      name: "Details",
      exact: true,
    });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const creator = detailFor(page, "Story").getByRole("link", {
      name: AUTHOR,
      exact: true,
    });
    await expect(creator).toHaveCSS("text-decoration-line", "underline");
    await creator.click();

    await expect(
      page.getByRole("heading", { name: AUTHOR, exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: `Back to ${SERIES_TITLE}` }).click();
    await expect(page).toHaveURL(new RegExp(`${SERIES}$`));
  });

  test("keeps the compact Details changes off a wider Android layout", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 640, height: 740 });
    await openDetails(page);

    await expect(about(page).getByRole("term")).toHaveText([
      "Title",
      "Story",
      "Art",
      "Year",
      "Format",
    ]);
    await expect(
      about(page).getByRole("button", { name: "Edit details", exact: true }),
    ).toHaveCount(0);
  });

  test("keeps creator and title stand-ins and hides the edit entry in Screenshot mode", async ({
    page,
  }) => {
    await useScreenshotStandIns(page);
    await openDetails(page);

    await expect(detailFor(page, "Title")).toContainText(/^Title\s*Series \d+/);
    await expect(detailFor(page, "Title")).not.toContainText(SERIES_TITLE);
    const writer = detailFor(page, "Story").getByRole("link", {
      name: /^Writer /,
    });
    await expect(writer).toBeVisible();
    await expect(about(page).getByText(AUTHOR, { exact: true })).toHaveCount(0);
    await expect(
      about(page).getByRole("button", { name: "Edit details", exact: true }),
    ).toHaveCount(0);

    await writer.click();
    await expect(page.getByRole("heading", { name: /^Writer / })).toBeVisible();
    await expect(page.getByText(AUTHOR, { exact: true })).toHaveCount(0);
  });

  test.describe("when the source lookup outlasts its Series page", () => {
    const other = {
      id: "0190a3e4-0000-8000-8000-0000000000a9",
      localNumber: 9,
      title: "Harbour Ledger",
      cover: null,
      bookCount: 1,
      readCount: 0,
      reason: { kind: "sameWriter" },
      isAdult: false,
    } as const;
    const otherYear = 2001;
    let first: PromiseWithResolvers<undefined>;
    let firstRead: PromiseWithResolvers<undefined>;
    test.use({
      backend: {
        ...withDetails,
        seriesOverview: async (id) => {
          const shown = await withDetails.seriesOverview(SERIES_ID);
          return id === SERIES_ID
            ? { ...shown, related: [{ ...other, reason: { ...other.reason } }] }
            : { ...shown, id: other.id, title: other.title, year: otherYear };
        },
        seriesDetails: async (id) => {
          if (id === SERIES_ID) {
            await first.promise;
            firstRead.resolve(undefined);
            return withDetails.seriesDetails();
          }
          return {
            ...withDetails.seriesDetails(),
            title: { fromFile: other.title, source: "files", edited: null },
            year: { fromFile: otherYear, source: "files" },
          };
        },
      },
    });

    test.beforeEach(() => {
      first = Promise.withResolvers<undefined>();
      firstRead = Promise.withResolvers<undefined>();
    });

    test("keeps values and sources from the series currently open", async ({
      page,
    }) => {
      await page.goto(SERIES);
      await page.getByRole("link", { name: new RegExp(other.title) }).click();
      await about(page)
        .getByRole("button", { name: "Details", exact: true })
        .click();
      const year = detailFor(page, "Year");
      await expect(year).toContainText(/2001.*ComicInfo/s);

      first.resolve(undefined);
      await firstRead.promise;
      await framesPassed(page);

      await expect(year).toContainText(/2001.*ComicInfo/s);
      await expect(year).not.toContainText(String(YEAR));
    });
  });

  test.describe("when the catalog refreshes the same Series", () => {
    const nextTitle = "The New Crossing";
    const nextYear = 2025;
    let refreshed: boolean;
    let delayOriginal: boolean;
    let currentDetails: PromiseWithResolvers<undefined>;
    let originalDetails: PromiseWithResolvers<undefined>;
    let originalStarted: PromiseWithResolvers<undefined>;
    let originalReturned: PromiseWithResolvers<undefined>;

    test.use({
      backend: {
        ...withDetails,
        seriesOverview: async (id) => {
          const shown = await withDetails.seriesOverview(id);
          return refreshed
            ? { ...shown, title: nextTitle, year: nextYear }
            : shown;
        },
        seriesDetails: async () => {
          if (refreshed) {
            await currentDetails.promise;
            return {
              ...withDetails.seriesDetails(),
              title: { fromFile: nextTitle, source: "files", edited: null },
              year: { fromFile: nextYear, source: "files" },
            };
          }
          originalStarted.resolve(undefined);
          if (delayOriginal) {
            await originalDetails.promise;
          }
          originalReturned.resolve(undefined);
          return withDetails.seriesDetails();
        },
      },
    });

    test.beforeEach(() => {
      refreshed = false;
      delayOriginal = false;
      currentDetails = Promise.withResolvers<undefined>();
      originalDetails = Promise.withResolvers<undefined>();
      originalStarted = Promise.withResolvers<undefined>();
      originalReturned = Promise.withResolvers<undefined>();
    });

    test("uses the refreshed title and year while the new source is being read", async ({
      page,
    }) => {
      await openDetails(page);
      const year = detailFor(page, "Year").getByRole("definition");
      const title = detailFor(page, "Title").getByRole("definition");
      await expect(year).toContainText(/2019.*From the folder name/s);
      await expect(title).toContainText(/From the folder name/);

      refreshed = true;
      await emitFakeEvent(page, "library-changed");
      await expect(title).toHaveText(nextTitle);
      await expect(year).toHaveText(String(nextYear));

      currentDetails.resolve(undefined);
      await expect(year).toContainText(/2025.*ComicInfo/s);
      await expect(title).toContainText(/The New Crossing.*ComicInfo/s);
    });

    test("keeps the current sources when an earlier request returns last", async ({
      page,
    }) => {
      delayOriginal = true;
      await openDetails(page);
      await originalStarted.promise;
      const year = detailFor(page, "Year").getByRole("definition");

      refreshed = true;
      currentDetails.resolve(undefined);
      await emitFakeEvent(page, "library-changed");
      await expect(year).toContainText(/2025.*ComicInfo/s);

      originalDetails.resolve(undefined);
      await originalReturned.promise;
      await framesPassed(page);

      await expect(year).toContainText(/2025.*ComicInfo/s);
      await expect(detailFor(page, "Title")).toContainText(
        /The New Crossing.*ComicInfo/s,
      );
    });
  });

  test.describe("with mismatched details from an older backend", () => {
    test.use({
      backend: {
        ...withDetails,
        seriesDetails: () => ({
          ...withDetails.seriesDetails(),
          title: { fromFile: "An older title", source: "files", edited: null },
          year: { fromFile: 1981, source: "files" },
          people: {
            fromFile: [{ name: "An older writer", roles: ["penciller"] }],
            edited: null,
          },
        }),
      },
    });

    test("uses the overview values without attaching the other values' sources", async ({
      page,
    }) => {
      await openDetails(page);
      await framesPassed(page);

      await expect(detailFor(page, "Title").getByRole("definition")).toHaveText(
        SERIES_TITLE,
      );
      await expect(detailFor(page, "Year").getByRole("definition")).toHaveText(
        String(YEAR),
      );
      await expect(detailFor(page, "Story").getByRole("definition")).toHaveText(
        AUTHOR,
      );
    });
  });

  test.describe("with a rejected source transport", () => {
    test.use({
      backend: {
        ...withDetails,
        seriesDetails: () => {
          throw new Error("the source transport was disconnected");
        },
      },
    });

    test("records the transport error once and keeps the overview usable", async ({
      page,
    }) => {
      const errors: string[] = [];
      const warnings: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (
          message.type() === "warning" &&
          message.text().includes("series metadata sources")
        ) {
          warnings.push(message.text());
        }
      });
      await openDetails(page);
      await framesPassed(page);

      await expect(detailFor(page, "Year").getByRole("definition")).toHaveText(
        "2019",
      );
      await expect(detailFor(page, "Title").getByRole("definition")).toHaveText(
        SERIES_TITLE,
      );
      expect(errors).toEqual([]);
      expect(warnings).toEqual([
        expect.stringContaining("the source transport was disconnected"),
      ]);
    });
  });

  test.describe("with only the overview available", () => {
    test.use({
      backend: {
        ...withDetails,
        seriesDetails: () => {
          throw new CommandFailure({
            code: "internal",
            message: "the source details are unavailable",
          });
        },
      },
    });

    test("keeps the known year without assigning an unknown source", async ({
      page,
    }) => {
      await openDetails(page);

      await expect(detailFor(page, "Year").getByRole("definition")).toHaveText(
        "2019",
      );
      await expect(
        about(page).getByText("From the folder name", { exact: true }),
      ).toHaveCount(0);
    });
  });
});

test.describe(
  "Details with sources in the overview",
  { tag: "@native" },
  () => {
    let shelf: FakeShelf;
    let overviewReads: number;
    let sourceReads: number;
    let sourcesEdited: boolean;

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Series details");
      shelf = new FakeShelf([UNREAD], { creators: [CREATOR], format: "Manga" });
      overviewReads = 0;
      sourceReads = 0;
      sourcesEdited = false;
    });

    test.use({
      backend: {
        ...withDetails,
        seriesOverview: async (id) => {
          overviewReads += 1;
          return {
            ...(await shelf.backend().seriesOverview(id)),
            year: YEAR,
            detailSources: {
              title: sourcesEdited ? "edited" : "folderName",
              year: sourcesEdited ? "files" : "folderName",
              creators: sourcesEdited ? "edited" : "files",
              format: "files",
            },
          };
        },
        seriesBooks: (id, listing, after) =>
          shelf.backend().seriesBooks(id, listing, after),
        bookmarkPages: (book, pages, isBookmarked) =>
          shelf.backend().bookmarkPages(book, pages, isBookmarked),
        seriesDetails: () => {
          sourceReads += 1;
          return {
            ...withDetails.seriesDetails(),
            title: {
              fromFile: "Other edition",
              source: "fileName",
              edited: null,
            },
            year: { fromFile: 1981, source: "fileName" },
            people: {
              fromFile: [{ name: "Other Writer", roles: ["writer"] }],
              edited: [{ name: "Other Writer", roles: ["penciller"] }],
            },
          };
        },
      },
    });

    test("uses the overview for sources before opening Details and through a bookmark refresh", async ({
      page,
    }) => {
      await page.goto(SERIES);
      const details = about(page).getByRole("button", {
        name: "Details",
        exact: true,
      });
      await expect(details).toHaveAttribute("aria-expanded", "false");
      await framesPassed(page);
      const beforeOpen = sourceReads;

      await details.click();
      await expect(detailFor(page, "Year")).toBeVisible();
      await framesPassed(page);
      const afterOpen = sourceReads;
      await details.click();

      const beforeBookmark = overviewReads;
      const book = shelf.titleOf(0);
      await page.getByRole("button", { name: `More for ${book}` }).click();
      await page
        .getByRole("dialog", { name: book })
        .getByRole("button", { name: "Bookmark", exact: true })
        .click();
      await expect(page.getByRole("img", { name: "Bookmarked" })).toBeVisible();
      await expect.poll(() => overviewReads).toBeGreaterThan(beforeBookmark);
      await framesPassed(page);
      const afterBookmark = sourceReads;

      await details.click();
      await expect(detailFor(page, "Year")).toBeVisible();
      expect({
        beforeOpen,
        afterOpen,
        afterBookmark,
        reopened: sourceReads,
      }).toEqual({
        beforeOpen: 0,
        afterOpen: 0,
        afterBookmark: 0,
        reopened: 0,
      });
    });

    test("uses the overview attribution even when the editor response disagrees", async ({
      page,
    }) => {
      await openDetails(page);

      await expect(detailFor(page, "Title")).toContainText(
        /From the folder name/,
      );
      await expect(detailFor(page, "Year")).toContainText(
        /2019.*From the folder name/s,
      );
      await expect(detailFor(page, "Story")).toContainText(
        /Gale Rowan.*ComicInfo/s,
      );
      await expect(detailFor(page, "Format")).toContainText(
        /Manga.*From the files \(ComicInfo\.xml\)/s,
      );
      await expect(
        about(page).getByText(/Other (edition|Writer)|1981/),
      ).toHaveCount(0);
      expect(sourceReads).toBe(0);
    });

    test("keeps aliases and their source lines without asking for the file values", async ({
      page,
    }) => {
      await useScreenshotStandIns(page);
      await openDetails(page);

      await expect(detailFor(page, "Title")).toContainText(
        /Series \d+.*From the folder name/s,
      );
      const creators = detailFor(page, "Story");
      await expect(
        creators.getByRole("link", { name: /^Writer / }),
      ).toBeVisible();
      await expect(creators).toContainText("ComicInfo");
      await expect(
        about(page).getByText(SERIES_TITLE, { exact: true }),
      ).toHaveCount(0);
      await expect(about(page).getByText(AUTHOR, { exact: true })).toHaveCount(
        0,
      );
      await expect(
        about(page).getByRole("button", { name: "Edit details" }),
      ).toHaveCount(0);
      expect(sourceReads).toBe(0);
    });

    test("reads the full editable details only on the editor route", async ({
      page,
    }) => {
      await openDetails(page);
      await expect(detailFor(page, "Year")).toBeVisible();
      expect(sourceReads).toBe(0);

      await about(page).getByRole("button", { name: "Edit details" }).click();
      await expect(page).toHaveURL(new RegExp(`${EDIT}$`));
      await expect(
        page.getByRole("heading", { name: "Edit details" }),
      ).toBeVisible();
      await expect.poll(() => sourceReads).toBe(1);
    });

    test("refreshes attribution after a source-only change", async ({
      page,
    }) => {
      await openDetails(page);

      const title = detailFor(page, "Title");
      const year = detailFor(page, "Year");
      const creators = detailFor(page, "Story");
      await expect(title).toContainText(SERIES_TITLE);
      await expect(creators).toContainText(AUTHOR);
      sourcesEdited = true;
      await emitFakeEvent(page, "library-changed");

      await expect(title).toContainText(/Edited by you/);
      await expect(year).toContainText(/2019.*ComicInfo/s);
      await expect(creators).toContainText(/Gale Rowan.*Edited by you/s);
      expect(sourceReads).toBe(0);
    });
  },
);
