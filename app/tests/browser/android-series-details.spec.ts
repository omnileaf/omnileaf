import type { Locator, Page } from "@playwright/test";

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
const CREATOR = { name: AUTHOR, role: "storyAndArt", seriesCount: 2 } as const;
const DETAILS = {
  title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
  people: { fromFile: [{ name: AUTHOR, role: "storyAndArt" }], edited: null },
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
    { id: SERIES_ID, title: SERIES_TITLE, cover: null, role: CREATOR.role },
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

  test("orders Details with Year before the credits and explains known sources", async ({
    page,
  }) => {
    await openDetails(page);

    await expect(about(page).getByRole("term")).toHaveText([
      "Title",
      "Year",
      "Story and art",
      "Format",
    ]);
    await expect(detailFor(page, "Year")).toHaveText(
      /2019.*From the folder name/s,
    );
    await expect(detailFor(page, "Story and art")).toContainText(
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
    const creator = detailFor(page, "Story and art").getByRole("link", {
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
      "Story and art",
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
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });
    await openDetails(page);

    await expect(detailFor(page, "Title")).toContainText(/^Title\s*Series \d+/);
    await expect(detailFor(page, "Title")).not.toContainText(SERIES_TITLE);
    const writer = detailFor(page, "Story and art").getByRole("link", {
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
