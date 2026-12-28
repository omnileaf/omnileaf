import {
  expect,
  MEDIUM_MIN_WIDTH,
  test,
  testOnlyInItsWebview,
  viewportOf,
} from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import {
  LONG_TITLE,
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { serveSampleArt } from "./screens.ts";

function sampleAsking(asked: Readonly<Record<string, string>>) {
  return sampleBackend(
    scenarioFrom(new URLSearchParams({ ...asked, platform: "android" })),
    { emit: () => undefined },
  );
}

const SERIES_04 = sampleSeriesId(4);
const VOLUME_THREE = sampleBookId(4, 3);
const SENT_REPORTS = JSON.stringify([
  {
    code: "R-8M4T",
    madeAtMs: Date.UTC(2026, 10, 2, 9),
    way: "send",
    statusKey: "c2FtcGxlLWtleQ",
  },
  {
    code: "R-3K7Q",
    madeAtMs: Date.UTC(2026, 9, 20, 18),
    way: "send",
    statusKey: "c2FtcGxlLWtleQ",
  },
]);

test.describe(
  "The sample library's sixth pass of design content on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "the Android phone's screens");
      await serveSampleArt(page);
    });

    test.describe("with seven categories and New chapters shown", () => {
      test.use({
        backend: sampleAsking({ content: "designs-more-categories" }),
      });

      test("lists every tab in the categories sheet, New chapters second", async ({
        page,
      }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Every category" }).click();

        const tabs = page
          .getByRole("dialog")
          .getByRole("radiogroup", { name: "Categories" })
          .getByRole("radio");

        await expect(tabs).toHaveText([
          "All",
          "New chapters",
          "Reading",
          "Manga",
          "Comics",
          "Plan to read",
          "Favourites",
          "Seinen",
          "Sea stories",
        ]);
      });
    });

    test.describe("with Series 04 under tabs, continuing on Volume 10", () => {
      test.use({
        backend: sampleAsking({ content: "designs-tabs-volume-10" }),
      });

      test("continues on Volume 10 at page 42 with nine volumes read", async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_04}`);

        const continuing = page.getByRole("region", { name: "Continue" });

        await expect(continuing).toContainText("Volume 10, page 42 of 190");
        await expect(continuing).toContainText("9 of 12 volumes read");
      });
    });

    test.describe("with the designs' base", () => {
      test.use({ backend: sampleAsking({ content: "designs" }) });

      test("leaves Volume 5 unread with 2 h 36 min left in Series 04", async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_04}`);

        await expect(
          page.getByRole("region", { name: "Continue" }),
        ).toContainText("about 2 h 36 min left in the series");
        await expect(
          page.getByRole("link", { name: /^Volume 5 Bookmarked Unread/u }),
        ).toBeVisible();
      });
    });

    test.describe("with Volume 5 saved at page 31", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-volume-5-started",
          volume6: "present",
        }),
      });

      test("lists Volume 5 at page 31 of 190 in Jump to a book", async ({
        page,
      }) => {
        await page.goto(`/read/${VOLUME_THREE}`);
        await pressControl(
          page.getByRole("button", { name: /Jump to a book/u }),
        );

        await expect(
          page.getByRole("dialog", { name: "Jump to a book" }),
        ).toContainText("Page 31 of 190");
      });
    });

    test.describe("with a search for harbour on connected folders", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-harbour-search",
          search: "harbour",
        }),
      });

      test("finds Chapter 12 of Series 04 and nothing not connected", async ({
        page,
      }) => {
        await page.goto("/search?q=harbour");

        await expect(
          page.getByRole("link", {
            name: /^Chapter 12 · The Harbour Gate at Night/u,
          }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("option", { name: /^Sample Series 04/u })
            .or(page.getByRole("link", { name: /^Sample Series 04/u })),
        ).toBeVisible();
        await expect(page.getByText("Not connected")).toHaveCount(0);
      });
    });

    test.describe("with two people in Series 04's file", () => {
      test.use({
        backend: sampleAsking({
          content: "designs-edit-details-two-people",
          details: "file",
        }),
      });

      test("lists story and art only in Edit details", async ({ page }) => {
        await page.goto(`/series/${SERIES_04}/edit`);

        const people = page.getByRole("group", { name: "People" });

        await expect(people.getByText("Story · Author A")).toBeVisible();
        await expect(people.getByText("Art · Author C")).toBeVisible();
        await expect(people.getByText(/^Colours · /u)).toHaveCount(0);
      });
    });

    test.describe("with the base's file summary", () => {
      test.use({
        backend: sampleAsking({ content: "designs", details: "file" }),
      });

      test("puts the file's summary back when asked in Edit details", async ({
        page,
      }) => {
        await page.goto(`/series/${SERIES_04}/edit`);
        await page
          .getByRole("button", { name: /^Use the file.*summary$/u })
          .click();

        await expect(page.locator("textarea[id$='-summary']")).toHaveValue(
          "A lighthouse keeper’s apprentice spends every winter writing letters to a sister across the northern sea.",
        );
      });
    });

    test.describe("with the long-titled series", () => {
      test.use({ backend: sampleAsking({ content: "designs-long-title" }) });

      test("credits Author A with Series 06's story and letters", async ({
        page,
      }) => {
        await page.goto(`/series/${sampleSeriesId(19)}`);
        await expect(page.locator("h1")).toHaveText(LONG_TITLE);
        await page
          .getByRole("link", { name: "Author A", exact: true })
          .first()
          .click();

        await expect(
          page.getByRole("link", { name: /^Sample Series 06/u }),
        ).toContainText("Story and letters");
      });
    });
  },
);

test.describe("The sample library's sixth-pass states on an Android phone", () => {
  testOnlyInItsWebview("android");

  test.beforeEach(async ({ page }) => {
    test.skip(viewportOf(page).width >= MEDIUM_MIN_WIDTH, "phones only");
    await serveSampleArt(page);
  });

  test.describe("in a shipped build", () => {
    test.use({ backend: sampleAsking({ build: "release" }) });

    test("leaves the development build's tools out of Settings › Advanced", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");
      await expect(page.locator("h1")).toBeVisible();

      await expect(
        page.getByText("Development build", { exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("in the sample's own development build", () => {
    test.use({ backend: sampleAsking({}) });

    test("keeps the development build's tools in Settings › Advanced", async ({
      page,
    }) => {
      await page.goto("/settings/advanced");

      await expect(
        page.getByText("Development build", { exact: true }).first(),
      ).toBeVisible();
    });
  });

  test.describe("in a build its store updated, with two reports sent", () => {
    test.use({ backend: sampleAsking({ updates: "store-updated" }) });

    test("offers 0.2.0's notes and the two reports, and no update check", async ({
      page,
    }) => {
      await page.addInitScript((reports) => {
        localStorage.setItem("omnileaf.yourReports", reports);
      }, SENT_REPORTS);
      await page.goto("/settings/about");

      await expect(page.getByText("Notes for 0.2.0 and earlier")).toBeVisible();
      await expect(page.getByText("2 sent")).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Check for updates/u }),
      ).toHaveCount(0);
    });
  });
});
