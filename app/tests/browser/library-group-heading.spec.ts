import type { Page } from "@playwright/test";

import type {
  LibraryCategory,
  LibraryDisplay,
  LibraryGrouping,
} from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_LIBRARY_VIEW } from "../../src/lib/ipc/bindings.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { boxOf, expect, onPlatform, test, viewportOf } from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(6);
const GROUP_HEAD_GAP = 16;
const FIRST_GROUP_INSET = 8;
const LATER_GROUP_INSET = 16;
const GROUP_GAP = 40;
const TITLE_TO_FIRST_GROUP = 24;
const CHEVRON_END_GAP = 4;
type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const FOLDER = {
  id: "comics-folder",
  kind: "linked",
  name: "Comics",
  location: "/media/Comics",
  isAvailable: true,
} satisfies WireFolder;

async function expectGroupInset(page: Page, name: string, inset: number) {
  const section = page.getByRole("region", { name, exact: true });
  const heading = section.getByRole("heading", { level: 2 });
  await expect(heading).toBeVisible();
  await expect
    .poll(async () => (await boxOf(heading)).y - (await boxOf(section)).y)
    .toBeCloseTo(inset, 0);
}

test.use({
  backend: {
    ...onPlatform("ios").backend,
    librarySeries: pagedSeries(() => LIBRARY),
    librarySeriesCount: () => LIBRARY.length,
    libraryFolders: () => ({ folders: [FOLDER], next: null }),
    folderSeries: (_folder, after, listing) =>
      pagedSeries(() => LIBRARY)(after, listing),
    folderSeriesCount: () => LIBRARY.length,
    libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "folder" }),
  },
});

test("sets a group's heading as a 20px title at weight 590 with the count in footnote type", async ({
  page,
}) => {
  await page.goto("/");
  const section = page.getByRole("region", { name: "Comics", exact: true });
  const heading = section.getByRole("heading", { level: 2 });

  await expect(heading).toHaveCSS("font-size", "20px");
  await expect(heading).toHaveCSS("line-height", "25px");
  await expect(heading).toHaveCSS("font-weight", "590");
  await expect(heading).toHaveCSS("letter-spacing", "-0.45px");
  await expect(section.getByText("6 series")).toHaveCSS("font-size", "13px");
});

test.describe("on android", () => {
  test.use({
    backend: {
      ...onPlatform("android").backend,
      librarySeries: pagedSeries(() => LIBRARY),
      librarySeriesCount: () => LIBRARY.length,
      libraryFolders: () => ({ folders: [FOLDER], next: null }),
      folderSeries: (_folder, after, listing) =>
        pagedSeries(() => LIBRARY)(after, listing),
      folderSeriesCount: () => LIBRARY.length,
      libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "folder" }),
    },
  });

  test("sets a group's heading in Material title type", async ({ page }) => {
    await page.goto("/");
    const heading = page
      .getByRole("region", { name: "Comics", exact: true })
      .getByRole("heading", { level: 2 });

    await expect(heading).toHaveCSS("font-size", "16px");
    await expect(heading).toHaveCSS("line-height", "24px");
    await expect(heading).toHaveCSS("font-weight", "500");
    await expect(heading).toHaveCSS("letter-spacing", "0.15px");
  });

  test("names no grouping under the Library title when grouped by folder", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.locator("main header").getByText("6 series", { exact: true }),
    ).toHaveCount(1);
    await expect(
      page
        .getByRole("region", { name: "Comics", exact: true })
        .getByText("6 series", { exact: true }),
    ).toHaveCount(1);
    await expect(page.getByText(/· by /)).toHaveCount(0);
  });
});

const WRITTEN = LIBRARY.slice(0, 3);
const GROUPED_BY_WRITER: FakeBackend = {
  ...onPlatform("android").backend,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  libraryWriters: () => ({
    writers: [{ name: "Author A", seriesCount: WRITTEN.length }],
    next: null,
  }),
  writerSeries: (_writer, after, listing) =>
    pagedSeries(() => WRITTEN)(after, listing),
  writerSeriesCount: () => WRITTEN.length,
  writerlessSeries: pagedSeries(() => LIBRARY.slice(3)),
  writerlessSeriesCount: () => LIBRARY.length - WRITTEN.length,
  libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "creator" }),
};

test.describe(
  "a writer's group on an Android phone",
  { tag: "@native" },
  () => {
    test.use({ backend: GROUPED_BY_WRITER });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material group heading");
    });

    test("stacks the writer's name over the count in Material body type", async ({
      page,
    }) => {
      await page.goto("/");
      const section = page.getByRole("region", { name: "Author A" });
      const heading = section.getByRole("heading", { level: 2 });
      const count = section.getByText("3 series", { exact: true });

      await expect(count).toHaveCSS("font-size", "14px");
      await expect(count).toHaveCSS("line-height", "20px");
      await expect(count).toHaveCSS("letter-spacing", "0.25px");
      const headingBox = await boxOf(heading);
      const countBox = await boxOf(count);
      expect(countBox.y).toBeCloseTo(headingBox.y + headingBox.height, 0);
      expect(countBox.x).toBeCloseTo(headingBox.x, 0);
    });

    test("starts the first group's heading 8px into its section and each later one 16px in", async ({
      page,
    }) => {
      await page.goto("/");
      await expectGroupInset(page, "Author A", FIRST_GROUP_INSET);
      await expectGroupInset(
        page,
        "No creator in the files",
        LATER_GROUP_INSET,
      );
    });

    test("opens the writer's page from a chevron link 4px from the edge", async ({
      page,
    }) => {
      await page.goto("/");
      const open = page
        .getByRole("region", { name: "Author A" })
        .getByRole("link", { name: "Open Author A" });

      const box = await boxOf(open);
      expect(viewportOf(page).width - (box.x + box.width)).toBeCloseTo(
        CHEVRON_END_GAP,
        0,
      );
      await expect(open.locator("[data-icon='chevron-right']")).toBeVisible();
      await open.click();

      await expect(page).toHaveURL(/\/creator\/Author%20A$/);
    });

    test("says the library is grouped by creator under its title", async ({
      page,
    }) => {
      await page.goto("/");

      await expect(
        page
          .locator("main header")
          .getByText("6 series · by creator", { exact: true }),
      ).toBeVisible();
    });

    test.describe("with series hidden", () => {
      test.use({
        backend: { ...GROUPED_BY_WRITER, libraryHiddenSeriesCount: () => 2 },
      });

      test("names the grouping after the hidden series", async ({ page }) => {
        await page.goto("/");

        await expect(
          page
            .locator("main header")
            .getByText("6 series · 2 hidden · by creator", {
              exact: true,
            }),
        ).toBeVisible();
      });
    });

    test("turns the chevron to face the end in a right-to-left layout", async ({
      page,
    }) => {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      await page.evaluate(() => {
        document.documentElement.dir = "rtl";
      });

      await expect(
        page
          .getByRole("link", { name: "Open Author A" })
          .locator("[data-icon='chevron-right']"),
      ).toHaveCSS("scale", "-1 1");
    });

    test("gives the series naming nobody no chevron", async ({ page }) => {
      await page.goto("/");

      await expect(
        page
          .getByRole("region", { name: "No creator in the files" })
          .getByRole("link", { name: /^Open/ }),
      ).toHaveCount(0);
    });
  },
);

const FIRST_HALF = LIBRARY.slice(0, 3);
const SECOND_HALF = LIBRARY.slice(3);
const SPACED_GROUPINGS: readonly {
  groupBy: Exclude<LibraryGrouping, "none">;
  first: string;
  next: string;
  backend: Partial<FakeBackend>;
}[] = [
  {
    groupBy: "creator",
    first: "Author A",
    next: "No creator in the files",
    backend: GROUPED_BY_WRITER,
  },
  {
    groupBy: "category",
    first: "Manga",
    next: "No category",
    backend: {
      libraryCategories: () =>
        [{ id: "manga", name: "Manga" }] as LibraryCategory[],
      categorySeries: (_category, after, listing) =>
        pagedSeries(() => FIRST_HALF)(after, listing),
      categorySeriesCount: () => FIRST_HALF.length,
      categorylessSeries: pagedSeries(() => SECOND_HALF),
      categorylessSeriesCount: () => SECOND_HALF.length,
    },
  },
  {
    groupBy: "folder",
    first: "Comics",
    next: "Manga",
    backend: {
      libraryFolders: () => ({
        folders: [FOLDER, { ...FOLDER, id: "manga-folder", name: "Manga" }],
        next: null,
      }),
      folderSeries: (folder, after, listing) =>
        pagedSeries(() => (folder === FOLDER.id ? FIRST_HALF : SECOND_HALF))(
          after,
          listing,
        ),
      folderSeriesCount: () => FIRST_HALF.length,
    },
  },
];
const SPACED_DISPLAYS: readonly LibraryDisplay[] = ["grid", "compact", "list"];

test.describe(
  "folder heading insets on an Android phone",
  { tag: "@native" },
  () => {
    const folders = [
      FOLDER,
      {
        ...FOLDER,
        id: "manga-folder",
        name: "Manga",
        location: "/media/Manga",
      },
      {
        ...FOLDER,
        id: "novels-folder",
        name: "Novels",
        location: "/media/Novels",
      },
    ] satisfies WireFolder[];
    let populatedFolders: readonly string[];

    function seriesIn(folder: string) {
      const index = folders.findIndex(({ id }) => id === folder);
      return populatedFolders.includes(folder)
        ? LIBRARY.slice(index, index + 1)
        : [];
    }

    function visibleSeries() {
      return folders.flatMap(({ id }) => seriesIn(id));
    }

    test.use({
      backend: {
        ...onPlatform("android").backend,
        librarySeries: pagedSeries(visibleSeries),
        librarySeriesCount: () => visibleSeries().length,
        libraryFolders: () => ({ folders, next: null }),
        folderSeries: (folder, after, listing) =>
          pagedSeries(() => seriesIn(folder))(after, listing),
        folderSeriesCount: (folder) => seriesIn(folder).length,
        libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy: "folder" }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material group heading");
      populatedFolders = ["manga-folder", "novels-folder"];
    });

    test("gives the first visible folder the smaller inset when an earlier folder is empty", async ({
      page,
    }) => {
      await page.goto("/");

      await expectGroupInset(page, "Manga", FIRST_GROUP_INSET);
      await expectGroupInset(page, "Novels", LATER_GROUP_INSET);
      await expect(
        page.getByRole("region", { name: "Comics", exact: true }),
      ).toHaveCount(0);
    });

    test("updates the insets as folders gain and lose series", async ({
      page,
    }) => {
      await page.goto("/");
      await expectGroupInset(page, "Novels", LATER_GROUP_INSET);

      populatedFolders = [FOLDER.id, "novels-folder"];
      await emitFakeEvent(page, "library-changed");

      await expectGroupInset(page, "Comics", FIRST_GROUP_INSET);
      await expectGroupInset(page, "Novels", LATER_GROUP_INSET);

      populatedFolders = ["novels-folder"];
      await emitFakeEvent(page, "library-changed");

      await expectGroupInset(page, "Novels", FIRST_GROUP_INSET);

      populatedFolders = [];
      await emitFakeEvent(page, "library-changed");

      await expect(page.getByText("Your library is empty")).toBeVisible();
      for (const { name } of folders) {
        await expect(
          page.getByRole("region", { name, exact: true }),
        ).toHaveCount(0);
      }
    });
  },
);

for (const { groupBy, first, next, backend } of SPACED_GROUPINGS) {
  for (const display of SPACED_DISPLAYS) {
    test.describe(
      `grouped by ${groupBy} in the ${display} display on an Android phone`,
      { tag: "@native" },
      () => {
        test.use({
          backend: {
            ...GROUPED_BY_WRITER,
            ...backend,
            libraryView: () => ({ ...DEFAULT_LIBRARY_VIEW, groupBy, display }),
          },
        });

        test.beforeEach(({ platform }) => {
          test.skip(platform !== "android", "Android's Material group heading");
        });

        test(`starts the first group's heading ${String(TITLE_TO_FIRST_GROUP)}px under the Library's count`, async ({
          page,
        }) => {
          await page.goto("/");
          const count = await boxOf(
            page
              .locator("main header")
              .getByText(/^6 series/)
              .first(),
          );
          const heading = await boxOf(
            page
              .getByRole("region", { name: first, exact: true })
              .getByRole("heading", { level: 2 }),
          );

          expect(heading.y - (count.y + count.height)).toBeCloseTo(
            TITLE_TO_FIRST_GROUP,
            0,
          );
        });

        test(`sets the covers ${String(GROUP_HEAD_GAP)}px under the group's count`, async ({
          page,
        }) => {
          await page.goto("/");
          const section = page.getByRole("region", {
            name: first,
            exact: true,
          });
          const count = await boxOf(
            section.getByText("3 series", { exact: true }),
          );
          const covers = await boxOf(section.getByRole("listitem").first());

          expect(covers.y - (count.y + count.height)).toBeCloseTo(
            GROUP_HEAD_GAP,
            0,
          );
        });

        if (display !== "list") {
          test(`sets the next group ${String(GROUP_GAP)}px under the covers`, async ({
            page,
          }) => {
            await page.goto("/");
            const last = await boxOf(
              page
                .getByRole("region", { name: first, exact: true })
                .getByRole("listitem")
                .last(),
            );
            const following = await boxOf(
              page
                .getByRole("region", { name: next, exact: true })
                .getByRole("heading", { level: 2 }),
            );

            expect(following.y - (last.y + last.height)).toBeCloseTo(
              GROUP_GAP,
              0,
            );
          });
        }
      },
    );
  }
}

type WireEntry = Awaited<
  ReturnType<FakeBackend["readingHistory"]>
>["entries"][number];

const ROW_TO_FIRST_GROUP = 16;
const STARTED_SERIES = LIBRARY.slice(0, 2);

function startedEntry(
  series: (typeof STARTED_SERIES)[number],
  number: number,
): WireEntry {
  return {
    book: `0190a3e4-0000-8000-8002-${String(number).padStart(12, "0")}`,
    bookTitle: `${series.title} v01`,
    kind: null,
    numbers: null,
    series: series.id,
    seriesNumber: series.localNumber,
    seriesTitle: series.title,
    position: 1,
    cover: null,
    startedAtMs: Date.UTC(2026, 9, 5, 20 - number),
    utcOffsetMinutes: 0,
    readSeconds: 600,
    readTo: { state: "page", page: 10, pageCount: 40 },
    reading: { state: "started", page: 10 },
    day: { day: 20_731, readSeconds: 600 },
  };
}

test.describe(
  "grouped with the Continue row on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: {
        ...GROUPED_BY_WRITER,
        libraryView: () => ({
          ...DEFAULT_LIBRARY_VIEW,
          groupBy: "creator",
          showsContinueRow: true,
        }),
        readingHistory: (_after, of) => ({
          entries:
            of.kind === "unfinished" ? STARTED_SERIES.map(startedEntry) : [],
          next: null,
        }),
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Material group heading");
    });

    test(`starts the first group's heading ${String(ROW_TO_FIRST_GROUP)}px under the Continue row`, async ({
      page,
    }) => {
      await page.goto("/");
      const row = await boxOf(
        page.getByRole("region", { name: "Continue reading" }),
      );
      const heading = await boxOf(
        page
          .getByRole("region", { name: "Author A", exact: true })
          .getByRole("heading", { level: 2 }),
      );

      expect(heading.y - (row.y + row.height)).toBeCloseTo(
        ROW_TO_FIRST_GROUP,
        0,
      );
    });
  },
);
