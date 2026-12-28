import type { Locator, Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  boxOf,
  expect,
  EXPANDED_MIN_WIDTH,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  viewportOf,
} from "./fixtures.ts";
import {
  FakeShelf,
  SERIES_ID,
  SERIES_TITLE,
  type SeriesDetails,
} from "./series-shelf.ts";

const READ = { state: "read" } as const;
const NOT_STARTED = { state: "notStarted" } as const;
const ON_PAGE_14 = { state: "started", page: 14 } as const;
const PAGE_COUNT = 192;
const EIGHT_BOOKS = [
  READ,
  READ,
  ON_PAGE_14,
  ...Array.from({ length: 5 }, () => NOT_STARTED),
];
const SUMMARY =
  "A lighthouse keeper’s apprentice spends a winter at the harbour gate, writing letters to a sister across the northern sea. Every letter comes back unopened, and every spring the ice breaks a little later, until the keeper stops counting the days and starts counting the ships that never arrive at the harbour.";
const TAGS = ["Slice of life", "Seinen", "Sea", "Letters"];
const ONE_CREATOR: Partial<SeriesDetails> = {
  format: "Manga",
  creators: [
    { name: "Author A", roles: ["writer", "penciller"], seriesCount: 1 },
  ],
  summary: SUMMARY,
  tags: TAGS,
};
const FOUR_CREATORS: readonly SeriesDetails["creators"][number][] = [
  { name: "Author A", roles: ["writer"], seriesCount: 1 },
  { name: "Author B", roles: ["writer"], seriesCount: 1 },
  { name: "Author C", roles: ["penciller"], seriesCount: 1 },
  { name: "Author D", roles: ["penciller"], seriesCount: 1 },
];
const TITLE_SIZE = "24px";
const PHONE_BAND = { height: 240 };
const DESKTOP_BAND = { width: 380, height: 220 };
const TOOLBAR_HEIGHT = 56;
const ASIDE_WIDTH = 280;
const CHIP_SIZE = 48;
const OUTER_REACH = 6;
const ANDROID_CHIP = 32;
const ANDROID_CHIP_GAP = 8;
const LONG_TITLE =
  "The Lighthouse Keeper’s Apprentice Spends Every Winter Writing Letters to a Sister Across the Northern Sea";
const TWO_HOURS_FORTY = 9600;
const NARROW_DESKTOP_WINDOW = { width: 360, height: 800 };
const NARROW_DESKTOP = { width: 1024, height: 800 };

function shelfBackend(shelf: FakeShelf): FakeBackend {
  return shelf.backend();
}

interface PressedLook {
  readonly isTinted: boolean;
  readonly corner: string;
  readonly menus: number;
  readonly url: string;
}

/** Notes how a control looks as the finger on it lifts, from inside the page, so that the finger can lift before Chromium's half a second for a long press is up, however slow the machine. */
async function lookAtRelease(
  control: Locator,
): Promise<() => Promise<PressedLook | undefined>> {
  const looks = await control.evaluateHandle((element) => {
    const noted: PressedLook[] = [];
    window.addEventListener(
      "pointerup",
      () => {
        for (const transition of element.getAnimations()) {
          transition.finish();
        }
        const { backgroundImage, borderTopLeftRadius } =
          getComputedStyle(element);
        noted.push({
          isTinted: backgroundImage !== "none",
          corner: borderTopLeftRadius,
          menus: document.querySelectorAll("[role=menu]").length,
          url: location.href,
        });
      },
      { capture: true, once: true },
    );
    return noted;
  });
  return () => looks.evaluate(([look]) => look);
}

for (const scale of [100, 130] as const) {
  const percentage = `${String(scale)}%`;
  test.describe(
    `the Android Series top bar at ${percentage} system text`,
    { tag: "@native" },
    () => {
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          ...shelfBackend(new FakeShelf(EIGHT_BOOKS)),
          watchSystemFontScale: async (channel) => {
            await channel.send(scale);
            return null;
          },
        },
      });

      for (const placement of ["band", "folded"] as const) {
        for (const name of ["Back", "More"] as const) {
          test(`keeps ${name} pressed until touch release or cancellation in the ${placement}`, async ({
            page,
            platform,
          }) => {
            test.skip(platform !== "android", "Android's top bar");
            const isBack = name === "Back";
            const back = page.getByRole("link", {
              name: "Back to the library",
            });
            const control = isBack
              ? back
              : page.getByRole("button", {
                  name: `More for ${SERIES_TITLE}`,
                  exact: true,
                });
            const menu = page.getByRole("menu");

            const openBar = async (): Promise<void> => {
              await openSeries(page);
              await expect(page.locator("html")).toHaveCSS(
                "--shown-text-scale",
                String(scale / 100),
              );
              await page.addStyleTag({
                content: `html { text-size-adjust: ${percentage}; }`,
              });
              if (placement === "folded") {
                await page.getByRole("main").evaluate((main) => {
                  main.scrollTo({ top: 600 });
                });
              }
              const bar = page.locator("header").filter({ has: back });
              await expect(
                bar.locator('span[aria-hidden="true"]').filter({
                  hasText: SERIES_TITLE,
                }),
              ).toHaveCSS("opacity", placement === "folded" ? "1" : "0");
            };

            const expectActivated = async (): Promise<void> => {
              if (isBack) {
                await expect(page).toHaveURL(/\/$/);
              } else {
                await expect(menu).toHaveCount(1);
                await expect(menu).toBeVisible();
                await expect(control).toHaveCSS(
                  "background-image",
                  `linear-gradient(${OPEN_TINTS[placement]}, ${OPEN_TINTS[placement]})`,
                );
                await expect(control).toHaveCSS(
                  "border-top-left-radius",
                  "8px",
                );
              }
            };

            await openBar();
            const seriesUrl = page.url();
            const box = await boxOf(control);
            expect([box.width, box.height]).toEqual([40, 40]);
            const touch = {
              x: isBack ? box.x - 3 : box.x + box.width + 3,
              y: middleOf(box),
            };
            expect(
              await control.evaluate(
                (element, { x, y }) =>
                  element.contains(document.elementFromPoint(x, y)),
                touch,
              ),
            ).toBe(true);

            const session = await page.context().newCDPSession(page);
            await session.send("Input.dispatchTouchEvent", {
              type: "touchStart",
              touchPoints: [touch],
            });
            await expect(control).not.toHaveCSS("background-image", "none");
            await expect(control).toHaveCSS("border-top-left-radius", "8px");
            await expect(menu).toHaveCount(0);
            await expect(page).toHaveURL(seriesUrl);
            await session.send("Input.dispatchTouchEvent", {
              type: "touchCancel",
              touchPoints: [],
            });
            await expect(control).toHaveCSS("background-image", "none");
            await expect(menu).toHaveCount(0);
            await expect(page).toHaveURL(seriesUrl);

            const atRelease = await lookAtRelease(control);
            await Promise.all([
              session.send("Input.dispatchTouchEvent", {
                type: "touchStart",
                touchPoints: [touch],
              }),
              session.send("Input.dispatchTouchEvent", {
                type: "touchEnd",
                touchPoints: [],
              }),
            ]);
            await expectActivated();
            expect(await atRelease()).toEqual({
              isTinted: true,
              corner: "8px",
              menus: 0,
              url: seriesUrl,
            });
            await session.detach();

            await openBar();
            await control.press("Enter");
            await expectActivated();

            await openBar();
            await control.click();
            await expectActivated();
          });
        }
      }
    },
  );
}

function hasToolbar(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

function title(page: Page): Locator {
  return page.getByRole("heading", { level: 1 });
}

function about(page: Page): Locator {
  return page.getByRole("region", { name: "About this series" });
}

function continueCard(page: Page): Locator {
  return page.getByRole("region", { name: /^(Continue|Up next|You’ve read)/ });
}

function middleOf(box: { y: number; height: number }): number {
  return box.y + box.height / 2;
}

async function onDesktopWindow(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  test.skip(!hasToolbar(page), "the desktop's card");
  await page.setViewportSize(size);
}

const OPEN_TINTS = {
  band: "rgba(65, 87, 73, 0.1)",
  folded: "rgba(88, 97, 90, 0.1)",
} as const;

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(title(page)).toBeVisible();
}

for (const [books, words] of [
  [EIGHT_BOOKS, "Mark as read"],
  [[READ, READ, READ], "Mark as unread"],
] as const) {
  test.describe(
    `the series More menu on an Android phone, offering ${words}`,
    { tag: "@native" },
    () => {
      test.use({ backend: shelfBackend(new FakeShelf([...books])) });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's series menu");
      });

      test(`offers one item that marks the books, reading ${words}`, async ({
        page,
      }) => {
        await openSeries(page);

        await page
          .getByRole("button", {
            name: `More for ${SERIES_TITLE}`,
            exact: true,
          })
          .click();

        await expect(
          page.getByRole("menu").getByRole("menuitem", { name: /^Mark/u }),
        ).toHaveText([words]);
      });
    },
  );
}

test.describe(
  "the series More menu on an Android phone, for a series with no books",
  { tag: "@native" },
  () => {
    test.use({ backend: shelfBackend(new FakeShelf([])) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's series menu");
    });

    test("offers the one Mark as read item, as other platforms offer marking", async ({
      page,
    }) => {
      await openSeries(page);

      await page
        .getByRole("button", { name: `More for ${SERIES_TITLE}`, exact: true })
        .click();

      await expect(
        page.getByRole("menu").getByRole("menuitem", { name: /^Mark/u }),
      ).toHaveText(["Mark as read"]);
    });
  },
);

test.describe(
  "the series More menu on an Android phone, once every book is marked read",
  { tag: "@native" },
  () => {
    test.use({ backend: shelfBackend(new FakeShelf(EIGHT_BOOKS)) });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's series menu");
    });

    test("turns Mark as read into Mark as unread", async ({ page }) => {
      await openSeries(page);
      const more = page.getByRole("button", {
        name: `More for ${SERIES_TITLE}`,
        exact: true,
      });
      await more.click();

      await page.getByRole("menuitem", { name: "Mark as read" }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
      await more.click();

      await expect(
        page.getByRole("menu").getByRole("menuitem", { name: /^Mark/u }),
      ).toHaveText(["Mark as unread"]);
    });
  },
);

test.describe("a series whose reading the library has timed", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(
        EIGHT_BOOKS,
        { ...ONE_CREATOR, secondsLeft: TWO_HOURS_FORTY },
        PAGE_COUNT,
      ),
    ),
  });

  test("says about how long the series has left to read on the card", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(continueCard(page)).toContainText(
      "Sample Series 04 v03, page 14 of 192 · about 2 h 40 min left in the series",
    );
  });

  test("leaves the time left off the card once Show time left is turned off", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.smartFeatures",
        JSON.stringify({ showsTimeLeft: false }),
      );
    });
    await openSeries(page);

    await expect(continueCard(page)).toContainText(
      "Sample Series 04 v03, page 14 of 192",
    );
    await expect(continueCard(page)).not.toContainText("left in the series");
  });
});

test.describe("a series whose reading isn't timed yet", () => {
  test.use({
    backend: shelfBackend(new FakeShelf(EIGHT_BOOKS, ONE_CREATOR, PAGE_COUNT)),
  });

  test("leaves the time left off the card", async ({ page }) => {
    await openSeries(page);

    await expect(continueCard(page)).toContainText(
      "Sample Series 04 v03, page 14 of 192",
    );
    await expect(continueCard(page)).not.toContainText("left in the series");
  });
});

for (const width of [360] as const) {
  test.describe(
    `a series' tags on an Android phone ${String(width)}px wide`,
    { tag: "@native" },
    () => {
      test.use({
        backend: shelfBackend(
          new FakeShelf(EIGHT_BOOKS, ONE_CREATOR, PAGE_COUNT),
        ),
        viewport: { width, height: 800 },
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's tag chips");
      });

      test("draws each tag 32px tall, 8px under the row above", async ({
        page,
      }) => {
        await openSeries(page);
        const tags = about(page).getByRole("list", { name: "Tags" });
        const links = await tags.getByRole("link").all();
        const chips = await Promise.all(
          links.map((link) => boxOf(link.locator("> *"))),
        );
        const rows = [...new Set(chips.map((chip) => chip.y))];

        expect(chips.map((chip) => chip.height)).toEqual(
          chips.map(() => ANDROID_CHIP),
        );
        expect(rows.length).toBeGreaterThan(1);
        expect(rows.slice(1).map((y, row) => y - (rows[row] ?? 0))).toEqual(
          rows.slice(1).map(() => ANDROID_CHIP + ANDROID_CHIP_GAP),
        );
      });

      test("splits the gap between two rows of tags at its middle, each tag keeping its full reach at the outer edges", async ({
        page,
      }) => {
        await openSeries(page);
        const tags = about(page).getByRole("list", { name: "Tags" });
        const links = tags.getByRole("link");
        const upper = await boxOf(links.first().locator("> *"));
        const lower = await boxOf(links.last().locator("> *"));
        const across = lower.x + Math.min(upper.width, lower.width) / 2;
        const tagAt = (y: number) =>
          page.evaluate(
            ([x, at]) =>
              document
                .elementFromPoint(x, at)
                ?.closest("a")
                ?.textContent.trim(),
            [across, y] as const,
          );

        expect(lower.y).toBeGreaterThan(upper.y);
        expect([
          await tagAt(upper.y - OUTER_REACH),
          await tagAt(upper.y + upper.height + 2),
          await tagAt(lower.y - 2),
          await tagAt(lower.y + lower.height + OUTER_REACH),
        ]).toEqual([TAGS[0], TAGS[0], TAGS.at(-1), TAGS.at(-1)]);
      });
    },
  );
}

test.describe("a series with one creator, a summary and tags", () => {
  test.use({
    backend: shelfBackend(new FakeShelf(EIGHT_BOOKS, ONE_CREATOR, PAGE_COUNT)),
  });

  test("names the series in 24px bold type", async ({ page }) => {
    await openSeries(page);

    await expect(title(page)).toHaveText(SERIES_TITLE);
    await expect(title(page)).toHaveCSS("font-size", TITLE_SIZE);
    await expect(title(page)).toHaveCSS("font-weight", "700");
  });

  test("credits one creator of story and art with By", async ({ page }) => {
    await openSeries(page);

    await expect(about(page).getByText("By Author A")).toBeVisible();
  });

  test("puts the format beside the number of books", async ({ page }) => {
    await openSeries(page);

    await expect(about(page).getByText("Manga · 8 books")).toBeVisible();
  });

  test("folds the summary to two lines, with More to read it all", async ({
    page,
  }) => {
    await openSeries(page);
    const summary = about(page).getByText(SUMMARY);
    const more = about(page).getByRole("button", { name: "More" });
    const lineHeight = await summary.evaluate((element) =>
      parseFloat(getComputedStyle(element).lineHeight),
    );

    expect((await boxOf(summary)).height).toBeLessThanOrEqual(
      lineHeight * 2 + 1,
    );
    await more.click();

    await expect(
      about(page).getByRole("button", { name: "Less" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect((await boxOf(summary)).height).toBeGreaterThan(lineHeight * 2 + 1);
  });

  test("tags the series with a badge for each tag", async ({ page }) => {
    await openSeries(page);

    await expect(
      about(page).getByRole("list", { name: "Tags" }).getByRole("listitem"),
    ).toHaveText(TAGS);
  });

  test("lists the series' details", async ({ page }) => {
    await openSeries(page);
    const details = about(page).getByRole("button", {
      name: "Details",
      exact: true,
    });
    if (await details.isVisible()) {
      await details.click();
    }

    const list = about(page).getByRole("definition");
    await expect(about(page).getByRole("term")).toHaveText([
      "Title",
      "Story",
      "Art",
      "Format",
    ]);
    await expect(list).toHaveText([
      SERIES_TITLE,
      "Author A",
      "Author A",
      "Manga",
    ]);
  });

  test.describe("with the details' sources known", () => {
    const shelf = shelfBackend(
      new FakeShelf(EIGHT_BOOKS, ONE_CREATOR, PAGE_COUNT),
    );
    test.use({
      backend: {
        ...shelf,
        seriesOverview: async (id) => ({
          ...(await shelf.seriesOverview(id)),
          year: 2019,
        }),
        seriesDetails: () => ({
          title: { fromFile: SERIES_TITLE, source: "folderName", edited: null },
          people: { fromFile: [], edited: null },
          tags: { fromFile: [], edited: null },
          summary: { fromFile: null, edited: null },
          year: { fromFile: 2019, source: "files" },
          language: null,
          isMarkedAdult: false,
          isRatedAdult: false,
        }),
      },
    });

    test("says under each value where it came from", async ({ page }) => {
      await openSeries(page);
      const details = about(page).getByRole("button", {
        name: "Details",
        exact: true,
      });
      if (await details.isVisible()) {
        await details.click();
      }

      await expect(
        about(page).getByText("From the folder name", { exact: true }),
      ).toBeVisible();
      await expect(
        about(page).getByText("From the files (ComicInfo.xml)", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(about(page).getByRole("term")).toHaveText([
        "Title",
        "Story",
        "Art",
        "Year",
        "Format",
      ]);
    });
  });

  test("offers to continue the book reading goes on from in a card", async ({
    page,
  }) => {
    await openSeries(page);
    const card = continueCard(page);

    await expect(card.getByRole("heading", { name: "Continue" })).toBeVisible();
    await expect(card).toContainText("Sample Series 04 v03, page 14 of 192");
    await expect(
      card.getByRole("link", {
        name: "Continue Sample Series 04 v03 at page 14",
      }),
    ).toHaveText("Continue");
    await expect(
      card.getByRole("progressbar", { name: "2 of 8 read" }),
    ).toHaveAttribute("aria-valuenow", "2");
  });

  test("ends the card's progress row with its button on desktops", async ({
    page,
  }) => {
    test.skip(!hasToolbar(page), "the desktop's card");
    await openSeries(page);
    const card = continueCard(page);

    const bar = await boxOf(card.getByRole("progressbar"));
    const button = await boxOf(card.getByRole("link"));
    const count = await boxOf(card.getByText("2 of 8 read"));

    expect(middleOf(button)).toBeCloseTo(middleOf(bar), 0);
    expect(count.x).toBeGreaterThan(bar.x + bar.width);
    expect(button.x).toBeGreaterThan(count.x + count.width);
  });

  test("keeps Continue on the progress row in a 1024px window", async ({
    page,
  }) => {
    await onDesktopWindow(page, NARROW_DESKTOP);
    await openSeries(page);
    const card = continueCard(page);

    const bar = await boxOf(card.getByRole("progressbar"));
    const button = await boxOf(card.getByRole("link"));

    expect(middleOf(button)).toBeCloseTo(middleOf(bar), 0);
  });

  test("marks every book read from the button beside the details", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(
      about(page).getByRole("button", { name: /Mark .*read/ }),
    ).toBeVisible();
  });

  test("lays the band of the cover's colour behind the cover", async ({
    page,
  }) => {
    await openSeries(page);
    const band = page.locator("[data-series-band]");
    const cover = await boxOf(about(page).getByRole("img").first());

    const drawn = await boxOf(band);

    if (hasToolbar(page)) {
      const toolbar = await boxOf(page.locator("[data-page-toolbar]"));
      expect(drawn.y).toBe(toolbar.y + toolbar.height);
      expect(drawn.width).toBe(DESKTOP_BAND.width);
      expect(drawn.height).toBe(DESKTOP_BAND.height);
    } else {
      const main = page.getByRole("main");
      const area = await boxOf(main);
      const areaWidth = await main.evaluate((element) => element.clientWidth);
      expect(drawn.y).toBe(0);
      expect(drawn.height).toBe(PHONE_BAND.height);
      expect({ start: drawn.x, end: drawn.x + drawn.width }).toEqual({
        start: area.x,
        end: area.x + areaWidth,
      });
      const column = await boxOf(about(page));
      expect(cover.x + cover.width / 2).toBeCloseTo(
        column.x + column.width / 2,
        0,
      );
    }
    expect(cover.y).toBeLessThan(drawn.y + drawn.height);
  });

  test("puts the way back and the page's name in a 56px toolbar on desktops", async ({
    page,
  }) => {
    test.skip(!hasToolbar(page), "the desktop's toolbar");
    await openSeries(page);
    const toolbar = page.locator("[data-page-toolbar]");

    const bar = await boxOf(toolbar);

    expect(bar.height).toBe(TOOLBAR_HEIGHT);
    const crumbs = toolbar.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Library" })).toBeVisible();
    await expect(crumbs.getByText(SERIES_TITLE)).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect((await boxOf(about(page))).width).toBe(ASIDE_WIDTH);
  });

  test("keeps the way back and the series' actions on round chips over the band on phones", async ({
    page,
  }) => {
    test.skip(
      viewportOf(page).width >= MEDIUM_MIN_WIDTH,
      "the phone's bar over the band",
    );
    await openSeries(page);
    const back = page.getByRole("link", { name: "Back to the library" });
    const more = page.getByRole("button", {
      name: `More for ${SERIES_TITLE}`,
      exact: true,
    });

    for (const chip of [back, more]) {
      const box = await boxOf(chip);
      expect([box.width, box.height]).toEqual([CHIP_SIZE, CHIP_SIZE]);
    }
    await more.click();
    await expect(
      page.getByRole("menuitem", { name: "Mark every book read" }),
    ).toBeVisible();
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`the series' details have no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openSeries(page);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("a series with a long title", () => {
  const backend = shelfBackend(new FakeShelf(EIGHT_BOOKS));
  test.use({
    viewport: { width: EXPANDED_MIN_WIDTH, height: 800 },
    backend: {
      ...backend,
      seriesOverview: async (id) => ({
        ...(await backend.seriesOverview(id)),
        title: LONG_TITLE,
      }),
    },
  });
  test.skip(({ isMobile }) => isMobile, "the desktop's toolbar");

  test("keeps Library whole in the toolbar, truncating the title instead", async ({
    page,
  }) => {
    await openSeries(page);
    const crumbs = page
      .locator("[data-page-toolbar]")
      .getByRole("navigation", { name: "Breadcrumb" });
    const library = page.getByRole("link", { name: "Library" });

    const link = await boxOf(crumbs.getByRole("link", { name: "Library" }));
    const crumb = await boxOf(
      crumbs.getByRole("listitem").filter({ has: library }),
    );

    expect(link.x + link.width).toBeLessThanOrEqual(crumb.x + crumb.width);
  });
});

test.describe("in a narrow desktop window", () => {
  test.use({
    backend: shelfBackend(new FakeShelf(EIGHT_BOOKS, ONE_CREATOR, PAGE_COUNT)),
    viewport: NARROW_DESKTOP_WINDOW,
  });

  test("keeps the series' actions inside the page", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop windows");
    await openSeries(page);
    const column = await boxOf(about(page));

    const mark = await boxOf(
      about(page).getByRole("button", { name: /^Mark/ }),
    );

    expect(mark.x + mark.width).toBeLessThanOrEqual(column.x + column.width);
  });
});

test.describe("a series with creators in two roles", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(EIGHT_BOOKS, {
        format: "Light novel",
        creators: [...FOUR_CREATORS],
      }),
    ),
  });

  test("credits the first creator of each role, then says how many more", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(about(page)).toContainText("Story: Author A · Art: Author C");
    await about(page)
      .getByRole("button", { name: "Show all 4 creators in Details" })
      .click();

    await expect(about(page).getByRole("term")).toHaveText([
      "Title",
      "Story",
      "Art",
      "Format",
    ]);
    await expect(about(page).getByRole("definition")).toHaveText([
      SERIES_TITLE,
      "Author A, Author B",
      "Author C, Author D",
      "Light novel",
    ]);
  });
});

test.describe("a series whose creators have no roles", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(EIGHT_BOOKS, {
        creators: FOUR_CREATORS.map(({ name }) => ({
          name,
          roles: [],
          seriesCount: 1,
        })),
      }),
    ),
  });

  test("credits the first two by name, then says how many more", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(about(page)).toContainText("By Author A, Author B");
    await expect(
      about(page).getByRole("button", {
        name: "Show all 4 creators in Details",
      }),
    ).toHaveText("+2 more");
  });

  test("names the more button by the count it shows, then where the rest are", async ({
    page,
  }) => {
    await openSeries(page);

    const more = about(page).getByRole("button", {
      name: "Show all 4 creators in Details",
    });

    await expect(more).toHaveAccessibleName(
      "+2 more, show all 4 creators in Details",
    );
  });
});

test.describe("a series the library knows nothing more about", () => {
  test.use({ backend: shelfBackend(new FakeShelf(EIGHT_BOOKS)) });

  test("leaves out the credits, summary and tags", async ({ page }) => {
    await openSeries(page);

    await expect(about(page).getByText(/^By /)).toHaveCount(0);
    await expect(about(page).getByRole("button", { name: "More" })).toHaveCount(
      0,
    );
    await expect(about(page).getByRole("list", { name: "Tags" })).toHaveCount(
      0,
    );
    await expect(
      about(page).getByText("8 books", { exact: true }),
    ).toBeVisible();
  });

  test("says what's next without a page count it doesn't have", async ({
    page,
  }) => {
    await openSeries(page);

    await expect(
      continueCard(page).getByText("Sample Series 04 v03, page 14", {
        exact: true,
      }),
    ).toBeVisible();
  });
});

test.describe("a series not started", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(
        Array.from({ length: 3 }, () => NOT_STARTED),
        {},
        PAGE_COUNT,
      ),
    ),
  });

  test("offers to start with its first book", async ({ page }) => {
    await openSeries(page);
    const card = continueCard(page);

    await expect(card.getByRole("heading", { name: "Up next" })).toBeVisible();
    await expect(card).toContainText(
      "Sample Series 04 v01 · 192 pages · unread",
    );
    await expect(
      card.getByRole("link", { name: "Start Sample Series 04 v01" }),
    ).toHaveText("Start Sample Series 04 v01");
  });

  test("moves the Start button under the bar once the largest text leaves it no room", async ({
    page,
  }) => {
    await onDesktopWindow(page, NARROW_DESKTOP);
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openSeries(page);
    const card = continueCard(page);

    const bar = await boxOf(card.getByRole("progressbar"));
    const button = await boxOf(card.getByRole("link"));
    const count = await boxOf(card.getByText("0 of 3 read"));

    expect(button.y).toBeGreaterThan(bar.y + bar.height);
    expect(button.x).toBeCloseTo(bar.x, 0);
    expect(middleOf(count)).toBeCloseTo(middleOf(bar), 0);
  });
});

test.describe("a series read to the end", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(
        Array.from({ length: 3 }, () => READ),
        {},
        PAGE_COUNT,
      ),
    ),
  });

  test("says every book is read, with nothing to continue", async ({
    page,
  }) => {
    await openSeries(page);
    const card = continueCard(page);

    await expect(
      card.getByRole("heading", {
        name: "You’ve read every book in this series",
      }),
    ).toBeVisible();
    await expect(card).toContainText("New books in its folder show up here.");
    await expect(card.getByRole("link")).toHaveCount(0);
  });
});

test.describe("a series with details while Screenshot mode is on", () => {
  test.use({
    backend: shelfBackend(
      new FakeShelf(EIGHT_BOOKS, {
        ...ONE_CREATOR,
        creators: [...FOUR_CREATORS],
      }),
    ),
  });

  test("shows stand-ins for its creators, summary and tags", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.screenshotMode",
        JSON.stringify({ activity: { kind: "on" } }),
      );
    });
    await openSeries(page);

    const shown = (await about(page).textContent()) ?? "";
    for (const own of [...FOUR_CREATORS.map(({ name }) => name), ...TAGS]) {
      expect(shown).not.toContain(own);
    }
    expect(shown).not.toContain(SUMMARY);
    await expect(about(page)).toContainText(
      /Story: Writer 04 ·\s+Art: Writer 02/u,
    );
    const tags = about(page)
      .getByRole("list", { name: "Tags" })
      .getByRole("listitem");
    await expect(tags).toHaveText(["Tag 3", "Tag 2", "Tag 4", "Tag 1"]);
  });
});
