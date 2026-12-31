import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import { NEW_LIBRARY_LISTING } from "../../src/lib/library/library-listing.ts";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  tokenColour,
} from "./fixtures.ts";
import { commandsAsked, emitFakeEvent } from "./fake-backend.ts";
import { foundByTitle } from "./found-series.ts";
import {
  pagedSeries,
  sampleSeries,
  SERIES_PER_PAGE,
} from "./series-catalog.ts";

const PHONE_WIDTH = 390;
const FIND_BUTTON = 40;
const TOUCH_TARGET = 48;
const WORDS_TO_FIND = 40;
const HIGHLIGHT_TO_FIND = 16;

const AWAY_AT = 1;
const CATALOG = sampleSeries(2).map((series, index) =>
  index === AWAY_AT ? { ...series, isConnected: false } : series,
);
const AWAY_SERIES = CATALOG[AWAY_AT];
const THERE = CATALOG[0];
const AWAY_TITLE = AWAY_SERIES?.title ?? "";
const SERIES_FIND = `Find the folder for ${AWAY_TITLE}`;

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

const AWAY_CHAPTER = "Salt and Harbour Lights";
const SHARE_FOLDER: MissingFolder = {
  ...FOLDER,
  problem: {
    kind: "shareUnreachable",
    share: { server: "nas", name: "nas/Comics" },
  },
};
const CHAPTER_HITS = [
  {
    series: THERE?.id ?? "",
    seriesNumber: THERE?.localNumber ?? 1,
    seriesTitle: THERE?.title ?? "",
    book: "0190a3e4-0000-8000-8000-000000000101",
    position: 1,
    title: "The Harbour Gate at Night",
    matchedIn: "fileName" as const,
    volume: null,
    cover: null,
    isAdult: false,
    file: { kind: "present" as const },
  },
  {
    series: AWAY_SERIES?.id ?? "",
    seriesNumber: AWAY_SERIES?.localNumber ?? 1,
    seriesTitle: AWAY_TITLE,
    book: "0190a3e4-0000-8000-8000-000000000102",
    position: 4,
    title: AWAY_CHAPTER,
    matchedIn: "fileName" as const,
    volume: null,
    cover: null,
    isAdult: false,
    file: { kind: "notConnected" as const },
  },
];

let asked: string[] = [];
let missingFolder = FOLDER;
let chapterFolder = FOLDER;

const backend = {
  ...DEFAULT_BACKEND,
  librarySeries: () => ({ series: CATALOG, next: null }),
  librarySearch: () => ({ series: foundByTitle(CATALOG), next: null }),
  librarySearchCount: () => CATALOG.length,
  librarySearchChapters: () => ({
    hits: CHAPTER_HITS,
    next: null,
    count: CHAPTER_HITS.length,
  }),
  seriesMissingFolder: (id) => {
    asked.push(`series ${id}`);
    return missingFolder;
  },
  bookMissingFolder: (id) => {
    asked.push(`book ${id}`);
    return chapterFolder;
  },
  relocateLibraryFolder: (id) => {
    asked.push(`relocate ${id}`);
    return null;
  },
} satisfies typeof DEFAULT_BACKEND;

test.use({ backend });

function searchField(page: Page): Locator {
  const main = page.getByRole("main");
  const name = "Search your library";
  return main
    .getByRole("searchbox", { name })
    .or(main.getByRole("combobox", { name }));
}

function seriesResults(page: Page): Locator {
  return page.locator('[aria-label="Series found"] > li');
}

async function search(page: Page): Promise<void> {
  await page.goto("/search");
  await searchField(page).fill("harbour");
  await expect(seriesResults(page)).toHaveCount(CATALOG.length);
}

function awaySeries(page: Page): Locator {
  return seriesResults(page).filter({ hasText: AWAY_TITLE });
}

/** Where a find button takes a finger, which is wider than what it draws. */
function targetOf(find: Locator) {
  return find.evaluate((button) => {
    const drawn = button.getBoundingClientRect();
    const before = getComputedStyle(button, "::before");
    const top = drawn.top + Number.parseFloat(before.top);
    const left = drawn.left + Number.parseFloat(before.left);
    return {
      top,
      left,
      bottom: top + Number.parseFloat(before.height),
      right: left + Number.parseFloat(before.width),
    };
  });
}

function seriesFind(page: Page): Locator {
  return awaySeries(page).getByRole("button", {
    name: SERIES_FIND,
    exact: true,
  });
}

function chapterFind(page: Page): Locator {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /^Chapter titles/ }) })
    .getByRole("button", { name: SERIES_FIND });
}

function notice(page: Page, title: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(title, { exact: true }) });
}

async function pressedLook(
  page: Page,
  selector: string,
): Promise<{ fill: string; behind: string; target: [number, number] }> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector,
  });
  await devtools.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
  const look = await page.locator(selector).evaluate((element) => {
    const drawn = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const target = getComputedStyle(element, "::before");
    const start = drawn.left + Number.parseFloat(target.left);
    return {
      fill:
        style.backgroundImage === "none"
          ? style.backgroundColor
          : style.backgroundImage,
      behind: target.backgroundColor,
      target: [start, start + Number.parseFloat(target.width)] as [
        number,
        number,
      ],
    };
  });
  await devtools.detach();
  return look;
}

test.describe(
  "a series or chapter that isn't connected in an Android phone's search",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's Not connected look");
      asked = [];
      missingFolder = FOLDER;
      chapterFolder = FOLDER;
    });

    test("dims the cover to 45% and ends the last line with the Not connected tag", async ({
      page,
    }) => {
      await search(page);

      const away = awaySeries(page);

      await expect(away.getByText("Not connected")).toBeVisible();
      await expect(away.locator('[data-slot="list-cover"]')).toHaveCSS(
        "opacity",
        "0.45",
      );
    });

    test("says why instead of opening a series that isn't connected", async ({
      page,
    }) => {
      await search(page);

      await awaySeries(page).click();

      await expect(notice(page, `${AWAY_TITLE} isn’t connected`)).toContainText(
        "It can’t be opened until its folder or drive is back.",
      );
      expect(new URL(page.url()).pathname).toBe("/search");
    });

    test("finds the series' folder from the notice", async ({ page }) => {
      await search(page);
      await awaySeries(page).click();

      await notice(page, `${AWAY_TITLE} isn’t connected`)
        .getByRole("button", { name: "Find the folder" })
        .click();

      await expect
        .poll(() => asked)
        .toEqual([
          `series ${AWAY_SERIES?.id ?? ""}`,
          `relocate ${FOLDER.folder.id}`,
        ]);
    });

    test("finds a chapter's folder from the button that ends its row", async ({
      page,
    }) => {
      await search(page);

      await chapterFind(page).click();

      await expect
        .poll(() => asked)
        .toEqual([
          `book ${CHAPTER_HITS[1]?.book ?? ""}`,
          `relocate ${FOLDER.folder.id}`,
        ]);
    });

    test("ends each away row with a 40px muted find button at the screen's edge", async ({
      page,
    }) => {
      await search(page);
      for (const find of [chapterFind(page), seriesFind(page)]) {
        const box = await boxOf(find);
        expect([box.width, box.height]).toEqual([FIND_BUTTON, FIND_BUTTON]);
        expect(box.x + box.width).toBe(PHONE_WIDTH);
        await expect(find).toHaveCSS(
          "color",
          await tokenColour(page, "--color-muted"),
        );
      }
    });

    test("ends an away series' words 40px before its find button, which sits at the row's top", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);
      const find = await boxOf(seriesFind(page));
      const tag = await boxOf(away.getByText("Not connected"));

      expect(find.y).toBe(row.y);
      expect(find.x - (tag.x + tag.width)).toBe(WORDS_TO_FIND);
    });

    test("keeps an away series' 48px find target inside its own row", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);

      const target = await targetOf(seriesFind(page));

      expect(target.bottom - target.top).toBe(TOUCH_TARGET);
      expect(target.top).toBeGreaterThanOrEqual(row.y);
      expect(target.bottom).toBeLessThanOrEqual(row.y + row.height);
    });

    test("stops a held away series' highlight before its find button", async ({
      page,
    }) => {
      await search(page);
      const away = awaySeries(page);
      const row = await boxOf(away);
      const find = await boxOf(seriesFind(page));
      await page.mouse.move(row.x + row.width / 4, row.y + row.height / 2);
      await page.mouse.down();

      const filled = await away.evaluate((item) =>
        [item, ...item.querySelectorAll("*")]
          .filter(
            (each) =>
              getComputedStyle(each).backgroundColor !== "rgba(0, 0, 0, 0)" &&
              each.closest("[data-slot='list-cover'], [data-icon]") === null,
          )
          .map((each) => {
            const box = each.getBoundingClientRect();
            return [box.left, box.top, box.right, box.bottom];
          }),
      );

      await page.mouse.up();

      expect(filled).toEqual([
        [row.x, row.y, find.x - HIGHLIGHT_TO_FIND, row.y + row.height],
      ]);
    });

    test("presses each away row's find button as a 40px circle, its target on screen", async ({
      page,
    }) => {
      await search(page);
      const finds = [
        `section:not(:has([aria-label="Series found"])) button[aria-label="${SERIES_FIND}"]`,
        `[aria-label="Series found"] button[aria-label="${SERIES_FIND}"]`,
      ];

      for (const find of finds) {
        const { fill, behind, target } = await pressedLook(page, find);
        expect(fill).not.toBe("rgba(0, 0, 0, 0)");
        expect(behind).toBe("rgba(0, 0, 0, 0)");
        expect(target[1] - target[0]).toBe(TOUCH_TARGET);
        expect(target[0]).toBeGreaterThanOrEqual(0);
        expect(target[1]).toBeLessThanOrEqual(PHONE_WIDTH);
      }
    });

    test("inks the matched words of an away title like a connected one", async ({
      page,
    }) => {
      await page.goto("/search");
      await searchField(page).fill("sample");
      const match = awaySeries(page).locator("mark");

      await expect(match).toHaveCSS(
        "color",
        await tokenColour(page, "--color-foreground"),
      );
    });

    test("says why instead of opening a chapter that isn't connected", async ({
      page,
    }) => {
      await search(page);

      await page
        .getByRole("button", { name: new RegExp(AWAY_CHAPTER) })
        .click();

      await expect(
        notice(page, `${AWAY_CHAPTER} isn’t connected`),
      ).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/search");
    });

    test.describe("on an Android tablet", () => {
      test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 900 } });

      test.describe("while a library refresh changes a series' connection", () => {
        let isConnected = false;
        let refreshAsked = false;
        let refresh = Promise.withResolvers<undefined>();
        test.beforeEach(() => {
          refreshAsked = false;
          refresh = Promise.withResolvers<undefined>();
        });
        test.use({
          backend: {
            ...backend,
            librarySearch: async () => {
              const connected = isConnected;
              if (refreshAsked) {
                await refresh.promise;
              }
              return {
                series: foundByTitle(
                  CATALOG.map((one) =>
                    one.id === AWAY_SERIES?.id
                      ? { ...one, isConnected: connected }
                      : one,
                  ),
                ),
                next: null,
              };
            },
          },
        });

        for (const startedConnected of [false, true]) {
          test(`preserves keyboard focus when an active ${startedConnected ? "result link" : "folder action"} disappears during refresh`, async ({
            page,
          }) => {
            isConnected = startedConnected;
            await search(page);
            const field = searchField(page);
            const find = seriesFind(page);
            const link = awaySeries(page).getByRole("link");
            const focused = startedConnected ? link : find;
            await expect(focused).toBeVisible();
            await expect(field).toBeFocused();

            isConnected = !startedConnected;
            refreshAsked = true;
            await emitFakeEvent(page, "library-changed");
            await expect
              .poll(async () => (await commandsAsked(page)).unanswered)
              .toBe(1);
            await field.press("ArrowDown");
            await page.keyboard.press("ArrowDown");
            if (!startedConnected) {
              await page.keyboard.press("Tab");
            }
            await expect(focused).toBeFocused();
            refresh.resolve(undefined);

            await expect(startedConnected ? find : link).toBeVisible();
            await expect(field).toBeFocused();
            await page.keyboard.press("ArrowDown");
            await expect(
              seriesResults(page).first().getByRole("link"),
            ).toBeFocused();
          });
        }
      });

      test.describe("with a newer search pending", () => {
        const nextWord = "lantern";
        const nextCatalog = sampleSeries(1, 5);
        let reads = 0;
        let first = Promise.withResolvers<typeof nextCatalog>();
        let refreshed = Promise.withResolvers<undefined>();
        let relocation = Promise.withResolvers<undefined>();

        test.beforeEach(() => {
          reads = 0;
          first = Promise.withResolvers<typeof nextCatalog>();
          refreshed = Promise.withResolvers<undefined>();
          relocation = Promise.withResolvers<undefined>();
        });

        test.use({
          backend: {
            ...backend,
            librarySearch: async (_after, query) => {
              if (query.text !== nextWord) {
                return { series: foundByTitle(CATALOG), next: null };
              }
              reads += 1;
              if (reads === 1) {
                return {
                  series: foundByTitle(await first.promise),
                  next: null,
                };
              }
              await refreshed.promise;
              return { series: foundByTitle(nextCatalog), next: null };
            },
            relocateLibraryFolder: async (id) => {
              asked.push(`relocate ${id}`);
              await relocation.promise;
              return null;
            },
          },
        });

        test("returns focus to Search when the new query's answer drops the focused series", async ({
          page,
        }) => {
          await search(page);
          const field = searchField(page);
          await field.press("ArrowDown");
          await expect(
            seriesResults(page).first().getByRole("link"),
          ).toBeFocused();

          await field.evaluate((input: HTMLInputElement, word) => {
            input.value = word;
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }, nextWord);

          await expect.poll(() => reads).toBe(1);
          await expect(
            seriesResults(page).first().getByRole("link"),
          ).toBeFocused();
          first.resolve(nextCatalog);
          await expect(seriesResults(page)).toHaveCount(nextCatalog.length);
          await expect(field).toBeFocused();
        });

        test("keeps deliberately moved focus when a new query replaces the results", async ({
          page,
        }) => {
          await search(page);
          const field = searchField(page);
          await field.press("ArrowDown");
          await expect(
            seriesResults(page).first().getByRole("link"),
          ).toBeFocused();
          const scope = page
            .getByRole("group", { name: "Search in" })
            .getByRole("button")
            .first();

          await scope.evaluate((button, word) => {
            const input = document.querySelector('input[type="search"]');
            if (
              input instanceof HTMLInputElement &&
              button instanceof HTMLElement
            ) {
              input.value = word;
              input.dispatchEvent(new Event("input", { bubbles: true }));
              button.focus();
            }
          }, nextWord);

          await expect.poll(() => reads).toBe(1);
          await expect(seriesResults(page)).toHaveCount(CATALOG.length);
          first.resolve(nextCatalog);
          await expect(seriesResults(page)).toHaveCount(nextCatalog.length);
          await expect(scope).toBeFocused();
        });

        test("keeps the keys off the earlier rows if a folder refresh supersedes the new search", async ({
          page,
        }) => {
          await search(page);
          const field = searchField(page);
          await seriesFind(page).press("Enter");
          await expect.poll(() => asked).toHaveLength(2);
          await field.fill(nextWord);
          await expect.poll(() => reads).toBe(1);
          relocation.resolve(undefined);
          await expect.poll(() => reads).toBe(2);

          first.resolve(nextCatalog);
          await expect
            .poll(async () => (await commandsAsked(page)).unanswered)
            .toBe(1);
          await field.press("ArrowDown");
          await expect(field).toBeFocused();
          await expect(seriesResults(page)).toHaveCount(CATALOG.length);
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL("/search");

          refreshed.resolve(undefined);
          const next = page.getByRole("link", {
            name: new RegExp(nextCatalog[0]?.title ?? ""),
          });
          await expect(next).toBeVisible();
          await field.press("ArrowDown");
          await expect(next).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(`/series/${nextCatalog[0]?.id ?? ""}`);
        });

        test("keeps the old results but ignores Enter while the new search is pending", async ({
          page,
        }) => {
          missingFolder = SHARE_FOLDER;
          await search(page);
          await searchField(page).fill(nextWord);
          await expect.poll(() => reads).toBe(1);

          await expect(seriesResults(page)).toHaveCount(CATALOG.length);
          await expect(searchField(page)).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL("/search");
          first.resolve(nextCatalog);

          await expect(
            page.getByRole("link", {
              name: new RegExp(nextCatalog[0]?.title ?? ""),
            }),
          ).toBeVisible();
          await expect(seriesFind(page)).toHaveCount(0);
          await expect(page.getByRole("dialog")).toHaveCount(0);
          expect(asked).toEqual([]);
        });

        test("enables the new rows when the library refresh answers before the original search", async ({
          page,
        }) => {
          await search(page);
          const field = searchField(page);
          await field.fill(nextWord);
          await expect.poll(() => reads).toBe(1);

          await emitFakeEvent(page, "library-changed");
          await expect.poll(() => reads).toBe(2);
          refreshed.resolve(undefined);
          const next = page.getByRole("link", {
            name: new RegExp(nextCatalog[0]?.title ?? ""),
          });
          await expect(next).toBeVisible();
          await field.press("ArrowDown");
          await expect(next).toBeFocused();

          first.resolve(CATALOG);
          await expect
            .poll(async () => (await commandsAsked(page)).unanswered)
            .toBe(0);
          await expect(next).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(`/series/${nextCatalog[0]?.id ?? ""}`);
        });
      });

      test.describe("when a folder comes back", () => {
        let reconnected = false;
        let relocation = Promise.withResolvers<undefined>();
        test.beforeEach(() => {
          reconnected = false;
          relocation = Promise.withResolvers<undefined>();
        });
        test.use({
          backend: {
            ...backend,
            librarySearch: () => ({
              series: foundByTitle(
                reconnected
                  ? CATALOG.map((one) => ({ ...one, isConnected: true }))
                  : CATALOG,
              ),
              next: null,
            }),
            librarySearchChapters: () => ({
              hits: CHAPTER_HITS.map((hit) =>
                reconnected
                  ? { ...hit, file: { kind: "present" as const } }
                  : hit,
              ),
              next: null,
              count: CHAPTER_HITS.length,
            }),
            relocateLibraryFolder: async (id) => {
              asked.push(`relocate ${id}`);
              await relocation.promise;
              return null;
            },
          },
        });

        test("opens the chapter again and returns to the field once its own find button is gone", async ({
          page,
        }) => {
          await search(page);
          const find = chapterFind(page);
          await find.press("Enter");
          await expect.poll(() => asked).toHaveLength(2);
          await expect(find).toBeFocused();

          reconnected = true;
          relocation.resolve(undefined);

          await expect(
            page.getByRole("link", { name: new RegExp(AWAY_CHAPTER) }),
          ).toBeVisible();
          await expect(searchField(page)).toBeFocused();
        });

        for (const when of [
          "on picker settlement",
          "on a library event before picker settlement",
          "after focus has intentionally moved",
        ] as const) {
          test(`keeps keyboard navigation available if the find button disappears ${when}`, async ({
            page,
          }) => {
            await search(page);
            const find = seriesFind(page);
            await find.press("Enter");
            await expect.poll(() => asked).toHaveLength(2);
            await expect(find).toBeFocused();

            const first = seriesResults(page).first().getByRole("link");
            if (when === "after focus has intentionally moved") {
              await first.focus();
            }
            reconnected = true;
            if (when === "on a library event before picker settlement") {
              await emitFakeEvent(page, "library-changed");
              await expect(find).toHaveCount(0);
            }
            relocation.resolve(undefined);

            await expect(awaySeries(page).getByRole("link")).toBeVisible();
            await expect
              .poll(async () => (await commandsAsked(page)).unanswered)
              .toBe(0);
            await expect(
              when === "after focus has intentionally moved"
                ? first
                : searchField(page),
            ).toBeFocused();
          });
        }
      });

      test("offers separate keyboard actions for a disconnected series and its folder", async ({
        page,
      }) => {
        await search(page);
        const list = page.getByRole("list", { name: "Series found" });
        const open = list.getByRole("button", {
          name: new RegExp(`^${AWAY_TITLE}.*Not connected`),
        });
        const find = seriesFind(page);

        await expect(find).toBeVisible();
        await expect(
          page.getByRole("searchbox", { name: "Search your library" }),
        ).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(
          list.getByRole("link", { name: new RegExp(THERE?.title ?? "") }),
        ).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(open).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(find).toBeFocused();
        await page.keyboard.press("Space");

        await expect
          .poll(() => asked)
          .toEqual([
            `series ${AWAY_SERIES?.id ?? ""}`,
            `relocate ${FOLDER.folder.id}`,
          ]);
        await expect(find).toBeFocused();
        await expect(notice(page, `${AWAY_TITLE} isn’t connected`)).toHaveCount(
          0,
        );

        await page.keyboard.press("Shift+Tab");
        await expect(open).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(
          notice(page, `${AWAY_TITLE} isn’t connected`),
        ).toBeVisible();
        await expect(page).toHaveURL("/search");
      });

      test("returns focus to the find button when the share instructions are cancelled", async ({
        page,
      }) => {
        missingFolder = SHARE_FOLDER;
        await search(page);
        const find = seriesFind(page);
        await find.press("Enter");
        const instructions = page.getByRole("dialog");
        await expect(instructions).toBeVisible();

        await instructions
          .getByRole("button", { name: "Not now" })
          .press("Enter");

        await expect(instructions).toBeHidden();
        await expect(find).toBeFocused();
        expect(asked).toEqual([`series ${AWAY_SERIES?.id ?? ""}`]);
      });

      test("returns to the chapter's find button after cancelling a tablet picker and switching to phone width", async ({
        page,
      }) => {
        await search(page);
        await seriesFind(page).press("Enter");
        await expect.poll(() => asked).toHaveLength(2);
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);
        chapterFolder = SHARE_FOLDER;
        await page.setViewportSize({ width: PHONE_WIDTH, height: 900 });

        const find = chapterFind(page);
        await find.press("Enter");
        const instructions = page.getByRole("dialog");
        await expect(instructions).toBeVisible();
        await instructions
          .getByRole("button", { name: "Not now" })
          .press("Enter");

        await expect(instructions).toBeHidden();
        await expect(find).toBeFocused();
        expect(asked.at(-1)).toBe(`book ${CHAPTER_HITS[1]?.book ?? ""}`);
      });

      test("uses stand-in names for both actions at the largest text size", async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.addInitScript(() => {
          localStorage.setItem(
            "omnileaf.screenshotMode",
            JSON.stringify({ activity: { kind: "on" } }),
          );
        });
        await search(page);
        const list = page.getByRole("list", { name: "Series found" });
        const open = list.getByRole("button", {
          name: /^Series \d{2,}, .*Not connected$/u,
        });
        await expect(open).toBeVisible();
        const label = (await open.getAttribute("aria-label")) ?? "";
        const [standIn = ""] = label.split(",");
        const find = list.getByRole("button", {
          name: `Find the folder for ${standIn}`,
          exact: true,
        });

        expect(standIn).toMatch(/^Series \d{2,}$/u);
        await expect(open).toContainText(standIn);
        await expect(find).toBeVisible();
        expect(await list.ariaSnapshot()).not.toContain(AWAY_TITLE);
        const openBox = await boxOf(open);
        const findBox = await boxOf(find);
        expect(openBox.x + openBox.width).toBeLessThanOrEqual(findBox.x);
        expect([findBox.width, findBox.height]).toEqual([
          FIND_BUTTON,
          FIND_BUTTON,
        ]);
        const target = await targetOf(find);
        expect(target.bottom - target.top).toBe(TOUCH_TARGET);
        expect(target.right - target.left).toBe(TOUCH_TARGET);
        expect(findBox.x + findBox.width).toBeLessThanOrEqual(
          MEDIUM_MIN_WIDTH + 100,
        );
        expect(await accessibilityViolations(page)).toEqual([]);

        await find.click();
        await expect
          .poll(() => asked)
          .toEqual([
            `series ${AWAY_SERIES?.id ?? ""}`,
            `relocate ${FOLDER.folder.id}`,
          ]);
      });

      test.describe("with paged results", () => {
        const catalog = sampleSeries(SERIES_PER_PAGE + 30);
        const readPage = pagedSeries(() => catalog);
        const last = catalog.at(-1);
        test.use({
          backend: {
            ...backend,
            librarySearch: async (after, _query, detail) => {
              const page = await readPage(after, NEW_LIBRARY_LISTING);
              const series = foundByTitle(page.series).map((one) =>
                detail === "reasons" && one.series.id === last?.id
                  ? {
                      ...one,
                      matched: [
                        { field: "tag" as const, name: "Harbour life" },
                      ],
                    }
                  : one,
              );
              return { ...page, series };
            },
            librarySearchCount: () => catalog.length,
          },
        });

        test("reveals the match explanation when navigating to the next page by keyboard", async ({
          page,
        }) => {
          await page.goto("/search");
          const input = searchField(page);
          await input.fill("harbour");
          const list = page.getByRole("list", { name: "Series found" });
          const first = list.getByRole("link", {
            name: /^Sample Series 0001\b/,
          });
          const lastOfFirstPage = list.getByRole("link", {
            name: /^Sample Series 0050\b/,
          });
          const end = list.getByRole("link", {
            name: new RegExp(last?.title ?? ""),
          });
          await expect(first).toBeVisible();
          await expect(lastOfFirstPage).toHaveCount(0);

          await input.press("ArrowDown");
          await expect(first).toBeFocused();
          await page.keyboard.press("End");
          await expect(lastOfFirstPage).toBeFocused();
          await expect(lastOfFirstPage.locator("..")).toHaveAttribute(
            "aria-setsize",
            String(catalog.length),
          );
          await page.keyboard.press("End");
          await expect(end).toBeFocused();
          await expect(end).toHaveAccessibleName(
            `${last?.title ?? ""}, Tag: Harbour life, One-shot`,
          );
          await expect(end.locator("[data-matched-in] mark")).toHaveText(
            "Harbour",
          );
          await page.keyboard.press("Home");
          await expect(first).toBeFocused();
          await page.keyboard.press("End");
          await expect(end).toBeFocused();
          await page.keyboard.press("Enter");

          await expect(page).toHaveURL(`/series/${last?.id ?? ""}`);
        });
      });

      test("tags a series that isn't connected and says why instead of opening it", async ({
        page,
      }) => {
        await search(page);

        await expect(awaySeries(page).getByText("Not connected")).toBeVisible();
        await awaySeries(page)
          .getByRole("button", { name: /Not connected/ })
          .click();

        await expect(
          notice(page, `${AWAY_TITLE} isn’t connected`),
        ).toBeVisible();
        expect(new URL(page.url()).pathname).toBe("/search");
      });

      test("starts an away series' cover and title where a connected one's start, its find button at the row's top", async ({
        page,
      }) => {
        await search(page);
        const there = seriesResults(page).filter({
          hasText: THERE?.title ?? "",
        });
        const away = awaySeries(page);
        const placeIn = async (option: Locator, titleText: string) => {
          const row = await boxOf(option);
          const cover = await boxOf(option.locator('[data-slot="list-cover"]'));
          const title = await boxOf(
            option.getByText(titleText, { exact: true }),
          );
          return [cover.x - row.x, cover.width, title.x - row.x];
        };
        const row = await boxOf(away);
        const find = await boxOf(seriesFind(page));

        expect(await placeIn(away, AWAY_TITLE)).toEqual(
          await placeIn(there, THERE?.title ?? ""),
        );
        expect(find.y).toBe(row.y);
      });
    });

    test.describe("while chapter search and refresh overlap", () => {
      const word = "lantern";
      const nextTitle = "Lantern stories";
      const nextBook = "0190a3e4-0000-8000-8000-000000000103";
      const nextHits = CHAPTER_HITS.slice(1).map((hit) => ({
        ...hit,
        book: nextBook,
        seriesTitle: nextTitle,
        title: "The Lantern Room",
      }));
      let reads = 0;
      let first = Promise.withResolvers<undefined>();
      let refresh = Promise.withResolvers<undefined>();
      test.beforeEach(() => {
        reads = 0;
        first = Promise.withResolvers<undefined>();
        refresh = Promise.withResolvers<undefined>();
      });
      test.use({
        backend: {
          ...backend,
          librarySearchChapters: async (query) => {
            if (query.text !== word) {
              return {
                hits: CHAPTER_HITS,
                next: null,
                count: CHAPTER_HITS.length,
              };
            }
            reads += 1;
            await (reads === 1 ? first.promise : refresh.promise);
            return { hits: nextHits, next: null, count: nextHits.length };
          },
        },
      });

      for (const refreshFirst of [true, false]) {
        test(`replaces the kept chapter action with the current one when the ${refreshFirst ? "refresh" : "original request"} answers first`, async ({
          page,
        }) => {
          await search(page);
          const oldFind = chapterFind(page);
          await expect(oldFind).toBeVisible();
          const field = searchField(page);
          await field.fill(word);
          await expect.poll(() => reads).toBe(1);
          await expect(oldFind).toBeVisible();
          await expect(field).toBeFocused();
          await emitFakeEvent(page, "library-changed");
          await expect.poll(() => reads).toBe(2);

          if (refreshFirst) {
            refresh.resolve(undefined);
          } else {
            first.resolve(undefined);
            await expect
              .poll(async () => (await commandsAsked(page)).unanswered)
              .toBe(1);
            await expect(oldFind).toBeVisible();
            await expect(field).toBeFocused();
            await page.keyboard.press("Enter");
            await expect(page).toHaveURL("/search");
            expect(asked).toEqual([]);
            refresh.resolve(undefined);
          }
          const find = page.getByRole("button", {
            name: `Find the folder for ${nextTitle}`,
            exact: true,
          });
          await expect(find).toBeVisible();
          await expect(oldFind).toHaveCount(0);
          await find.press("Enter");
          await expect
            .poll(() => asked)
            .toEqual([`book ${nextBook}`, `relocate ${FOLDER.folder.id}`]);
          first.resolve(undefined);
        });
      }
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await search(page);
        await expect(awaySeries(page).getByText("Not connected")).toBeVisible();
        await expect(
          page.getByRole("button", { name: new RegExp(AWAY_CHAPTER) }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

for (const { platform, width, project } of [
  { platform: "ios", width: PHONE_WIDTH, project: "ios-phone" },
  { platform: "ios", width: 820, project: "webkit-tablet" },
  { platform: "macos", width: 1280, project: "webkit-desktop" },
  { platform: "windows", width: 1280, project: "chromium-desktop" },
  { platform: "linux", width: 1280, project: "webkit-desktop" },
] as const) {
  test.describe(`a disconnected search result on ${platform} at ${String(width)}px`, () => {
    test.use({ backend, platform, viewport: { width, height: 900 } });

    test(
      "keeps the existing option and has no inline folder action",
      { tag: "@native" },
      async ({ page }, testInfo) => {
        test.skip(
          testInfo.project.name !== project,
          "Use each platform's browser and screen size",
        );
        await search(page);

        const list = page.getByRole("listbox", { name: "Series found" });
        await expect(
          list.getByRole("option", { name: new RegExp(AWAY_TITLE) }),
        ).toBeVisible();
        await expect(
          list.getByRole("button", { name: SERIES_FIND }),
        ).toHaveCount(0);
      },
    );
  });
}
