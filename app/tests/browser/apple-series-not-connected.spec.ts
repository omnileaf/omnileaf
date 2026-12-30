import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  expect,
  LARGEST_TEXT_SCALE,
  rescanning,
  setTextScale,
  sidewaysOverflow,
  test,
} from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READ = { state: "read" } as const;
const STARTED = { state: "started", page: 14 } as const;
const UNREAD = { state: "notStarted" } as const;
const PAGE_COUNT = 100;
const PLACE_REACHED = `Page ${String(STARTED.page)} of ${String(PAGE_COUNT)}`;

const FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

const IPHONES = [
  ["upright", { width: 390, height: 844 }],
  ["on its side", { width: 844, height: 390 }],
] as const;
const IPADS = [
  ["upright", { width: 820, height: 1180 }],
  ["on its side", { width: 1180, height: 820 }],
] as const;
const SMALLEST_IPHONE = { width: 320, height: 568 } as const;

type Reach = "away" | "partly" | "here";

const SHELF = new FakeShelf([READ, STARTED, UNREAD, UNREAD], {}, PAGE_COUNT);
const FIRST = SHELF.titleOf(0);
const STARTED_BOOK = SHELF.titleOf(1);
const FIRST_AWAY_WHEN_PARTLY = 2;
const CONNECTIONS = {
  away: { kind: "notConnected" },
  partly: { kind: "partlyConnected", booksNotConnected: 2 },
  here: { kind: "connected" },
} as const satisfies Record<Reach, unknown>;

let reach: Reach = "away";
let asked: string[] = [];

function reachBooks(): void {
  for (const [index, book] of SHELF.books.entries()) {
    const isAway =
      reach === "away" ||
      (reach === "partly" && index >= FIRST_AWAY_WHEN_PARTLY);
    book.file = { kind: isAway ? "notConnected" : "present" };
  }
}

function shelfInReach(): FakeBackend {
  const shelf = SHELF.backend();
  return {
    ...shelf,
    seriesOverview: async (id) => {
      reachBooks();
      return {
        ...(await shelf.seriesOverview(id)),
        connection: CONNECTIONS[reach],
      };
    },
    seriesBooks: (id, listing, after) => {
      reachBooks();
      return shelf.seriesBooks(id, listing, after);
    },
    seriesMissingFolder: (id) => {
      asked.push(`series ${id}`);
      return reach === "here" ? null : FOLDER;
    },
    bookMissingFolder: (id) => {
      asked.push(`book ${id}`);
      return FOLDER;
    },
    rescanLibraryFolder: rescanning((id) => {
      asked.push(`rescan ${id}`);
      return {
        id,
        name: FOLDER.folder.name,
        outcome: { kind: "unreachable" },
      };
    }),
    relocateLibraryFolder: (id) => {
      asked.push(`relocate ${id}`);
      return null;
    },
  };
}

function wholeCard(page: Page): Locator {
  return page.getByRole("status", { name: `${SERIES_TITLE} isn’t connected` });
}

function partlyCard(page: Page): Locator {
  return page.getByRole("group", { name: "2 of 4 books aren’t connected" });
}

function notice(page: Page, title: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });
}

function cover(page: Page): Locator {
  return page.getByRole("img", { name: `Cover of ${SERIES_TITLE}` });
}

function rowOf(page: Page, title: string): Locator {
  return page.getByRole("button", {
    name: new RegExp(`^${title} .*connected$`, "iu"),
  });
}

/** The list draws only the rows near the window, so a row further down is there once its list has been scrolled to. */
async function reachRow(row: Locator): Promise<void> {
  const page = row.page();
  await page
    .getByRole("table", { name: "Books" })
    .or(page.getByRole("list", { name: "Books" }))
    .scrollIntoViewIfNeeded();
  await expect(async () => {
    if ((await row.count()) === 0) {
      await page
        .getByRole("button", { name: /^More for/ })
        .last()
        .scrollIntoViewIfNeeded();
    }
    expect(await row.count()).toBe(1);
  }).toPass();
}

function describeDevice(
  device: string,
  size: { readonly width: number; readonly height: number },
): void {
  test.describe(`${device} showing a series whose folder is away`, () => {
    test.use({ viewport: size });

    test("dims the cover, tags the series and warns above Continue", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await expect(wholeCard(page)).toContainText(
        "Its folder or drive may be disconnected. You can still change its reading state and tags. Your reading progress is safe.",
      );
      await expect(wholeCard(page).getByRole("button")).toHaveText([
        "Find the folder",
        "Check again",
      ]);
      await expect(cover(page)).toHaveCSS("opacity", "0.45");
      await expect(
        page.getByRole("region", { name: "About" }).getByText("Not connected"),
      ).toBeVisible();
      const find = page.getByRole("button", {
        name: `Find the folder for ${STARTED_BOOK}`,
      });
      await expect(find).toBeVisible();
      const card = await wholeCard(page).boundingBox();
      const button = await find.boundingBox();
      expect((card?.y ?? 0) + (card?.height ?? 0)).toBeLessThan(button?.y ?? 0);
    });

    test("says why a book won't open and leaves its reading as it was", async ({
      page,
    }) => {
      const marked = SHELF.marked.length;
      await page.goto(`/series/${SERIES_ID}`);

      await reachRow(rowOf(page, FIRST));
      await rowOf(page, FIRST).click();

      await expect(notice(page, `${FIRST} isn’t connected`)).toContainText(
        "It can’t be opened until its folder or drive is back.",
      );
      expect(new URL(page.url()).pathname).toBe(`/series/${SERIES_ID}`);
      await expect(
        page.getByText(new RegExp(PLACE_REACHED, "iu")).first(),
      ).toBeAttached();
      expect({
        marked: SHELF.marked.length - marked,
        readings: SHELF.books.map(({ reading }) => reading),
      }).toEqual({ marked: 0, readings: [READ, STARTED, UNREAD, UNREAD] });
    });

    test("finds a book's folder from its menu, where reading is off", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      const more = page.getByRole("button", {
        name: `More for ${STARTED_BOOK}`,
      });
      await reachRow(more);
      await more.click();
      const actions = page.getByRole("menu").or(page.getByRole("dialog"));
      await expect(
        actions.getByText("Continue reading").locator(".."),
      ).toHaveAttribute("aria-disabled", "true");

      await actions.getByText("Find the folder").click();

      await expect
        .poll(() => asked)
        .toEqual([`book ${SHELF.idOf(1)}`, `relocate ${FOLDER.folder.id}`]);
    });

    test("opens everything again once the folder is back while the page is open", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      await expect(wholeCard(page)).toBeVisible();
      await reachRow(rowOf(page, FIRST));

      reach = "here";
      await emitFakeEvent(page, "library-changed");

      await expect(wholeCard(page)).toHaveCount(0);
      await expect(cover(page)).toHaveCSS("opacity", "1");
      await expect(page.getByText("Not connected")).toHaveCount(0);
      await expect(
        page.getByRole("link", {
          name: `Continue ${STARTED_BOOK} at page ${String(STARTED.page)}`,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: new RegExp(`^${FIRST}`) }),
      ).toBeAttached();
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(`/series/${SERIES_ID}`);
        await expect(wholeCard(page)).toBeVisible();
        await reachRow(rowOf(page, FIRST));

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }

    test("names the books that are away and keeps the rest open", async ({
      page,
    }) => {
      reach = "partly";
      await page.goto(`/series/${SERIES_ID}`);

      await expect(partlyCard(page)).toContainText(
        `${SHELF.titleOf(2)} and ${SHELF.titleOf(3)} are on a drive that isn’t connected. The other 2 open as usual. Your reading progress is safe.`,
      );
      await expect(partlyCard(page).getByRole("button")).toHaveText([
        "Find the folder",
      ]);
      await expect(cover(page)).toHaveCSS("opacity", "1");
      await expect(
        page.getByRole("link", {
          name: new RegExp(`^Continue ${STARTED_BOOK}`),
        }),
      ).toBeVisible();
      await reachRow(
        page.getByRole("link", { name: new RegExp(`^${FIRST}`, "u") }),
      );
      await reachRow(rowOf(page, SHELF.titleOf(2)));
    });
  });
}

function startsAway(): void {
  test.use({ backend: shelfInReach() });
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "ios", "the iPhone and iPad's Not connected look");
    reach = "away";
    asked = [];
  });
}

test.describe("on an iPhone", { tag: "@native" }, () => {
  startsAway();

  for (const [turned, size] of IPHONES) {
    describeDevice(`an iPhone ${turned}`, size);
  }

  test("keeps the page as it was when finding the folder is cancelled", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);

    await wholeCard(page)
      .getByRole("button", { name: "Find the folder" })
      .click();

    await expect
      .poll(() => asked)
      .toEqual([`series ${SERIES_ID}`, `relocate ${FOLDER.folder.id}`]);
    await expect(wholeCard(page)).toBeVisible();
    await expect(page.getByText(PLACE_REACHED).first()).toBeVisible();
    await expect(notice(page, "Still not connected")).toHaveCount(0);
  });

  test("says it's still not connected when checking again finds the folder away", async ({
    page,
  }) => {
    await page.goto(`/series/${SERIES_ID}`);

    await wholeCard(page).getByRole("button", { name: "Check again" }).click();

    await expect(notice(page, "Still not connected")).toHaveCount(1);
    expect(asked).toEqual([
      `series ${SERIES_ID}`,
      `rescan ${FOLDER.folder.id}`,
      `series ${SERIES_ID}`,
    ]);
  });

  for (const [where, size, scale] of [
    ["a 320 px iPhone", SMALLEST_IPHONE, 1],
    ["a 390 px iPhone at 200% text", IPHONES[0][1], LARGEST_TEXT_SCALE],
    ["a 320 px iPhone at 200% text", SMALLEST_IPHONE, LARGEST_TEXT_SCALE],
  ] as const) {
    test(`keeps every tag and action inside the page on ${where}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await setTextScale(page, scale);
      await page.goto(`/series/${SERIES_ID}`);
      await reachRow(rowOf(page, FIRST));

      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  }
});

test.describe("on an iPad", () => {
  test.use({ platform: "ios" });
  startsAway();

  for (const [turned, size] of IPADS) {
    describeDevice(`an iPad ${turned}`, size);
  }
});

const VOLUMES = new SectionShelf(volumes(1, 2, 3));

test.describe("volume covers whose folder is away", { tag: "@native" }, () => {
  const shelf = VOLUMES.backend();
  test.use({
    backend: {
      ...shelf,
      seriesOverview: async (id) => ({
        ...(await shelf.seriesOverview(id)),
        connection: { kind: "notConnected" },
      }),
      seriesBooks: async (id, listing, after) => {
        const listed = await shelf.seriesBooks(id, listing, after);
        return {
          ...listed,
          books: listed.books.map((book) => ({
            ...book,
            file: { kind: "notConnected" as const },
          })),
        };
      },
    },
  });

  test("say why on an iPhone instead of opening", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "the iPhone's Not connected look");
    await page.goto(`/series/${SERIES_ID}`);

    await page
      .getByRole("list", { name: "Volumes" })
      .getByRole("button", { name: /^Volume 1.*Not connected$/u })
      .click();

    await expect(notice(page, "Volume 1 isn’t connected")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/series/${SERIES_ID}`);
  });
});
