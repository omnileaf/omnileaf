import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  EXPANDED_MIN_WIDTH,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  rescanning,
  setTextScale,
  test,
} from "./fixtures.ts";
import { SectionShelf, volumes } from "./series-sections-shelf.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const READ = { state: "read" } as const;
const UNREAD = { state: "notStarted" } as const;

const FOLDER: MissingFolder = {
  folder: {
    id: "0190a3e4-0000-7000-8000-0000000000f1" as MissingFolder["folder"]["id"],
    kind: "linked",
    name: "Comics",
    location: "/storage/1A2B-3C4D/Comics",
    isAvailable: false,
  },
  problem: { kind: "driveDisconnected" },
  hiddenSeries: 0,
  isShownAnyway: true,
};

const PHONE_WIDTH = 390;
const CARD_INSET = 32;
const CARD_PADDING = 16;
const CARD_TITLE_GAP = 4;
const CARD_ACTIONS_GAP = 8;
const CARD_TITLE_LINE = 20;
const CARD_TO_UP_NEXT = 24;

let asked: string[] = [];
let missingAnswers: (MissingFolder | null)[] = [];

const SHELF = new FakeShelf([READ, READ, UNREAD, UNREAD]);
for (const book of SHELF.books) {
  book.file = { kind: "notConnected" };
}
const UP_NEXT = SHELF.titleOf(2);

function awayShelf(): FakeBackend {
  const shelf = SHELF.backend();
  return {
    ...shelf,
    seriesOverview: async (id) => ({
      ...(await shelf.seriesOverview(id)),
      connection: { kind: "notConnected" },
    }),
    seriesMissingFolder: (id) => {
      asked.push(`series ${id}`);
      return missingAnswers.length > 1
        ? (missingAnswers.shift() ?? null)
        : (missingAnswers[0] ?? null);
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

test.use({ backend: awayShelf() });

function card(page: Page): Locator {
  return page
    .locator('[data-slot="alert"]')
    .filter({ hasText: `${SERIES_TITLE} isn’t connected` });
}

function notice(page: Page, title: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });
}

test.describe(
  "a series that isn't connected on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected look");
      asked = [];
      missingAnswers = [FOLDER];
    });

    test("dims the cover, tags the count line and warns above Continue", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await expect(card(page)).toContainText(
        "Its folder or drive may be disconnected. You can still change its reading state and tags. Your reading progress is safe.",
      );
      await expect(
        page.getByRole("img", { name: `Cover of ${SERIES_TITLE}` }),
      ).toHaveCSS("opacity", "0.45");
      await expect(
        page.getByRole("region", { name: "About" }).getByText("Not connected"),
      ).toBeVisible();
    });

    test("insets the warning 32px from each edge, 24px above Up next", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);
      const warning = await boxOf(card(page));
      const title = await boxOf(
        card(page).getByText(`${SERIES_TITLE} isn’t connected`),
      );
      const words = await boxOf(
        card(page).getByText("Its folder or drive may be disconnected."),
      );
      const actions = await boxOf(
        card(page).getByRole("button", { name: "Find the folder" }),
      );
      const upNext = await boxOf(
        page
          .locator("[role=region]")
          .filter({ has: page.getByRole("heading", { name: "Up next" }) }),
      );

      expect(warning.x).toBe(CARD_INSET);
      expect(PHONE_WIDTH - (warning.x + warning.width)).toBe(CARD_INSET);
      expect(title.y - warning.y).toBe(CARD_PADDING);
      expect(title.height).toBe(CARD_TITLE_LINE);
      expect(words.y - (title.y + title.height)).toBe(CARD_TITLE_GAP);
      expect(actions.y - (words.y + words.height)).toBe(CARD_ACTIONS_GAP);
      expect(warning.y + warning.height - (actions.y + actions.height)).toBe(
        CARD_PADDING,
      );
      expect(upNext.y - (warning.y + warning.height)).toBe(CARD_TO_UP_NEXT);
    });

    test("finds the folder from the card", async ({ page }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await card(page).getByRole("button", { name: "Find the folder" }).click();

      await expect
        .poll(() => asked)
        .toEqual([`series ${SERIES_ID}`, `relocate ${FOLDER.folder.id}`]);
    });

    test("says it's still not connected when checking again finds the folder away", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await card(page).getByRole("button", { name: "Check again" }).click();

      await expect(notice(page, "Still not connected")).toBeVisible();
      expect(asked).toEqual([
        `series ${SERIES_ID}`,
        `rescan ${FOLDER.folder.id}`,
        `series ${SERIES_ID}`,
      ]);
    });

    test("says nothing when checking again finds the folder back", async ({
      page,
    }) => {
      missingAnswers = [FOLDER, null];
      await page.goto(`/series/${SERIES_ID}`);

      await card(page).getByRole("button", { name: "Check again" }).click();

      await expect
        .poll(() => asked)
        .toEqual([
          `series ${SERIES_ID}`,
          `rescan ${FOLDER.folder.id}`,
          `series ${SERIES_ID}`,
        ]);
      await expect(notice(page, "Still not connected")).toHaveCount(0);
    });

    test("says why instead of opening a book that isn't connected", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await page
        .getByRole("button", { name: new RegExp(`^${SHELF.titleOf(0)}`) })
        .click();

      await expect(
        notice(page, `${SHELF.titleOf(0)} isn’t connected`),
      ).toContainText("It can’t be opened until its folder or drive is back.");
      expect(new URL(page.url()).pathname).toBe(`/series/${SERIES_ID}`);
    });

    test("turns Continue into Find the folder for the next book", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await page
        .getByRole("button", { name: `Find the folder for ${UP_NEXT}` })
        .click();

      await expect
        .poll(() => asked)
        .toEqual([`book ${SHELF.idOf(2)}`, `relocate ${FOLDER.folder.id}`]);
    });

    for (const width of [MEDIUM_MIN_WIDTH + 100, EXPANDED_MIN_WIDTH + 200]) {
      test.describe(`on an Android tablet ${String(width)}px wide`, () => {
        test.use({ viewport: { width, height: 900 } });

        test("warns, dims and tags the series, and its books say why", async ({
          page,
        }) => {
          await page.goto(`/series/${SERIES_ID}`);

          await expect(card(page)).toBeVisible();
          await expect(
            page.getByRole("img", { name: `Cover of ${SERIES_TITLE}` }),
          ).toHaveCSS("opacity", "0.45");
          const away = page.getByRole("button", {
            name: new RegExp(`^${SHELF.titleOf(0)}`),
          });
          await page
            .getByRole(width >= EXPANDED_MIN_WIDTH ? "table" : "list", {
              name: "Books",
            })
            .scrollIntoViewIfNeeded();
          await away.click();
          await expect(
            notice(page, `${SHELF.titleOf(0)} isn’t connected`),
          ).toBeVisible();
        });

        test("turns Continue into Find the folder for the next book", async ({
          page,
        }) => {
          await page.goto(`/series/${SERIES_ID}`);

          await page
            .getByRole("button", { name: `Find the folder for ${UP_NEXT}` })
            .click();

          await expect
            .poll(() => asked)
            .toEqual([`book ${SHELF.idOf(2)}`, `relocate ${FOLDER.folder.id}`]);
        });
      });
    }

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(`/series/${SERIES_ID}`);
        await expect(card(page)).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

const PARTLY = new FakeShelf([READ, UNREAD, UNREAD, UNREAD]);
for (const book of PARTLY.books.slice(2)) {
  book.file = { kind: "notConnected" };
}

test.describe(
  "a series that is partly connected on an Android phone",
  { tag: "@native" },
  () => {
    const shelf = PARTLY.backend();
    let booksReleased: Promise<void> = Promise.resolve();
    test.use({
      backend: {
        ...shelf,
        seriesBooks: async (id, listing, after) => {
          await booksReleased;
          return shelf.seriesBooks(id, listing, after);
        },
        seriesOverview: async (id) => ({
          ...(await shelf.seriesOverview(id)),
          connection: { kind: "partlyConnected", booksNotConnected: 2 },
        }),
        seriesMissingFolder: (id) => {
          asked.push(`series ${id}`);
          return FOLDER;
        },
        relocateLibraryFolder: (id) => {
          asked.push(`relocate ${id}`);
          return null;
        },
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected look");
      asked = [];
      booksReleased = Promise.resolve();
    });

    function partlyCard(page: Page): Locator {
      return page
        .locator('[data-slot="alert"]')
        .filter({ hasText: "2 of 4 books aren’t connected" });
    }

    test("names the books that aren't connected and offers only Find the folder", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await expect(partlyCard(page)).toContainText(
        `${PARTLY.titleOf(2)} and ${PARTLY.titleOf(3)} are on a drive that isn’t connected. The other 2 open as usual. Your reading progress is safe.`,
      );
      await expect(partlyCard(page).getByRole("button")).toHaveText([
        "Find the folder",
      ]);
    });

    test("finds the folder from the card and still continues from a book that is there", async ({
      page,
    }) => {
      await page.goto(`/series/${SERIES_ID}`);

      await partlyCard(page)
        .getByRole("button", { name: "Find the folder" })
        .click();

      await expect
        .poll(() => asked)
        .toEqual([`series ${SERIES_ID}`, `relocate ${FOLDER.folder.id}`]);
      await expect(
        page.getByRole("link", { name: new RegExp(PARTLY.titleOf(1)) }).first(),
      ).toBeVisible();
    });

    test("isn't announced, as its words change once the books are there", async ({
      page,
    }) => {
      let release: () => void = () => undefined;
      booksReleased = new Promise((resolve) => {
        release = resolve;
      });
      const announced = page
        .getByRole("status")
        .filter({ hasText: "2 of 4 books aren’t connected" });
      await page.goto(`/series/${SERIES_ID}`);
      await expect(partlyCard(page)).toContainText("They’re on a drive");
      await expect(announced).toHaveCount(0);

      release();

      await expect(partlyCard(page)).toContainText(
        `${PARTLY.titleOf(2)} and ${PARTLY.titleOf(3)} are on a drive`,
      );
      await expect(announced).toHaveCount(0);
    });

    test("leaves the cover and count line as they are", async ({ page }) => {
      await page.goto(`/series/${SERIES_ID}`);
      await expect(partlyCard(page)).toBeVisible();

      await expect(
        page.getByRole("img", { name: `Cover of ${SERIES_TITLE}` }),
      ).toHaveCSS("opacity", "1");
    });
  },
);

const AWAY_VOLUMES = new SectionShelf(volumes(1, 2, 3));
const HELD_LONG_ENOUGH_MS = 800;
const SUBPIXEL = 0.5;
const COVERS_SHOWN_ON = [
  { screen: "phone", size: { width: PHONE_WIDTH, height: 844 } },
  { screen: "tablet", size: { width: 820, height: 1180 } },
  { screen: "tablet held sideways", size: { width: 1180, height: 820 } },
  { screen: "phone on its side", size: { width: 915, height: 412 } },
] as const;

for (const { screen, size } of COVERS_SHOWN_ON) {
  test.describe(
    `the volume covers of a series that isn't connected on an Android ${screen}`,
    { tag: "@native" },
    () => {
      const shelf = AWAY_VOLUMES.backend();
      test.use({
        viewport: size,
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

      function volumeCovers(page: Page): Locator {
        return page
          .getByRole("list", { name: "Volumes" })
          .getByRole("listitem");
      }

      async function scrollToCovers(page: Page): Promise<void> {
        await page
          .getByRole("list", { name: "Volumes" })
          .scrollIntoViewIfNeeded();
        await expect(volumeCovers(page)).toHaveCount(3);
      }

      test.beforeEach(async ({ page, platform }) => {
        test.skip(platform !== "android", "Android's Not connected look");
        await page.goto(`/series/${SERIES_ID}`);
        await scrollToCovers(page);
      });

      test("dims each cover and tags it, as the book rows do", async ({
        page,
      }) => {
        const first = volumeCovers(page).first();
        const cover = first.locator("[data-pickable-link] > span").first();

        expect(
          await cover.evaluate((element) => ({
            fill: getComputedStyle(element).backgroundColor,
            wrong: [...element.children].filter(
              (part) =>
                getComputedStyle(part).opacity !==
                (part.hasAttribute("data-read-mark") ? "1" : "0.45"),
            ).length,
          })),
        ).toEqual({
          fill: expect.stringMatching(/0\.45\)$/),
          wrong: 0,
        });
        await expect(first.getByText("Not connected")).toBeVisible();
      });

      for (const textScale of [1, LARGEST_TEXT_SCALE]) {
        test(`keeps each cover and its tag as wide as its place at text scale ${String(textScale)}`, async ({
          page,
        }) => {
          await setTextScale(page, textScale);
          await page.reload();
          await scrollToCovers(page);
          const place = await boxOf(volumeCovers(page).first());
          const tile = volumeCovers(page).first();

          const cover = await boxOf(
            tile.locator("[data-pickable-link] > span").first(),
          );
          const tag = await boxOf(tile.getByText("Not connected"));

          expect(cover.x).toBeCloseTo(place.x, 0);
          expect(cover.width).toBeCloseTo(place.width, 0);
          expect(tag.x + tag.width).toBeLessThanOrEqual(
            place.x + place.width + SUBPIXEL,
          );
        });
      }

      if (screen !== "phone") {
        for (const textScale of [1, LARGEST_TEXT_SCALE]) {
          test(`keeps the words inside each tag at text scale ${String(textScale)}`, async ({
            page,
          }) => {
            await setTextScale(page, textScale);
            await page.reload();
            await scrollToCovers(page);

            const spill = await volumeCovers(page)
              .first()
              .getByText("Not connected")
              .evaluate((tag) => tag.scrollWidth - tag.clientWidth);

            expect(spill).toBeLessThanOrEqual(0);
          });
        }
      }

      test("says why instead of opening a volume that isn't connected", async ({
        page,
      }) => {
        const first = volumeCovers(page)
          .first()
          .getByRole("button", { name: /^Volume 1.*Not connected$/u });

        await first.click();

        await expect(notice(page, "Volume 1 isn’t connected")).toContainText(
          "It can’t be opened until its folder or drive is back.",
        );
        expect(new URL(page.url()).pathname).toBe(`/series/${SERIES_ID}`);
      });

      test("still starts picking from a cover held while it isn't connected", async ({
        page,
      }) => {
        const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
        await page.clock.install();
        await volumeCovers(page)
          .first()
          .getByRole("button")
          .first()
          .dispatchEvent("pointerdown", touch);
        await page.clock.runFor(HELD_LONG_ENOUGH_MS);

        await expect(
          volumeCovers(page).first().getByRole("checkbox"),
        ).toBeChecked();
      });
    },
  );
}
