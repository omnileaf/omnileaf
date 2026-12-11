import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";

import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  tokenColour,
} from "./fixtures.ts";
import {
  FakeShelf,
  SERIES_FOLDER,
  SERIES_ID,
  SERIES_TITLE,
} from "./series-shelf.ts";

const TABLET = { width: 820, height: 1180 };
const NARROWEST_WINDOW = { width: 200, height: 568 };
const TOOLTIP_UNDER_THE_BAR = 0;

type PhonePlatform = Extract<Platform, "ios" | "android">;

const BUTTON_HEIGHT = { ios: 34, android: 40 } satisfies Record<
  PhonePlatform,
  number
>;
const CONTINUE_HEIGHT = { ios: 50, android: 40 } satisfies Record<
  PhonePlatform,
  number
>;
const CONTINUE_COVER_WIDTH = { ios: 72, android: 64 } satisfies Record<
  PhonePlatform,
  number
>;
const DETAILS_CHEVRON = {
  ios: { closed: "chevron-right", open: "chevron-down" },
  android: { closed: "chevron-down", open: "chevron-up" },
} satisfies Record<PhonePlatform, { closed: string; open: string }>;

test.use({
  backend: new FakeShelf([{ state: "read" }, { state: "notStarted" }], {
    creators: [
      { name: "Author A", roles: ["writer", "penciller"], seriesCount: 2 },
    ],
  }).backend(),
});

async function openSeries(page: Page): Promise<void> {
  await page.goto(`/series/${SERIES_ID}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

function back(page: Page): Locator {
  return page.getByRole("link", { name: "Back to the library" });
}

function readingState(page: Page): Locator {
  return page.getByRole("button", { name: "Reading state: Reading" });
}

function markRead(page: Page): Locator {
  return page.getByRole("button", { name: `Mark ${SERIES_TITLE} read` });
}

function tags(page: Page): Locator {
  return page.getByRole("button", { name: `Tags for ${SERIES_TITLE}` });
}

function details(page: Page): Locator {
  return page.getByRole("button", { name: "Details" });
}

function continueCard(page: Page): Locator {
  return page.getByRole("region", { name: "Up next" });
}

function creatorLink(page: Page): Locator {
  return page
    .getByRole("region", { name: "About this series" })
    .getByRole("link", { name: "Author A" })
    .first();
}

test.describe(
  "the top of the series page on a phone",
  { tag: "@native" },
  () => {
    test("shows the way back as a circle holding only its chevron", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const box = await boxOf(back(page));

      expect(box.width).toBeCloseTo(box.height, 0);
      await expect(back(page)).toHaveText("");
    });

    test("draws the held way back with 8px corners on an Android phone", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openSeries(page);
      const box = await boxOf(back(page));

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();

      await expect(back(page)).toHaveCSS("border-top-left-radius", "8px");
      await page.mouse.up();
    });

    test("names the held way back in a tooltip under it on an Android phone", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await openSeries(page);
      const tooltip = page
        .getByText("Back to the library", { exact: true })
        .locator("..");

      await back(page).dispatchEvent("pointerdown", {
        pointerType: "touch",
        isPrimary: true,
      });

      await expect(tooltip).toBeVisible();
      await expect(tooltip).toHaveCSS("opacity", "1");
      const bar = await boxOf(page.getByRole("main").locator("header").first());
      expect((await boxOf(tooltip)).y - (bar.y + bar.height)).toBeCloseTo(
        TOOLTIP_UNDER_THE_BAR,
        0,
      );
    });

    test("keeps the named way back on an iPad", async ({ page, platform }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);

      await expect(back(page)).toHaveText("Library");
    });

    test("sets the series actions on the phone's own buttons", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const state = await boxOf(readingState(page));
      const mark = await boxOf(markRead(page));
      const tag = await boxOf(tags(page));

      expect(state.height).toBeCloseTo(BUTTON_HEIGHT[platform], 0);
      expect(mark.height).toBeCloseTo(BUTTON_HEIGHT[platform], 0);
      expect(mark.width).toBeCloseTo(mark.height, 0);
      expect(tag.width).toBeCloseTo(tag.height, 0);
    });

    test("centres the actions on an iPhone and stretches the reading state on Android", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const state = await boxOf(readingState(page));
      const mark = await boxOf(markRead(page));
      const pageWidth = page.viewportSize()?.width ?? 0;

      if (platform === "ios") {
        expect((state.x + mark.x + mark.width) / 2).toBeCloseTo(
          pageWidth / 2,
          0,
        );
        await expect(markRead(page)).toHaveCSS("border-top-width", "0px");
      } else {
        expect(state.width).toBeGreaterThan(pageWidth / 2);
        expect(
          await markRead(page).evaluate(
            (element) => getComputedStyle(element).boxShadow,
          ),
        ).toContain(
          `${await tokenColour(page, "--native-color-button-outline-edge")} 0px 0px 0px 1px inset`,
        );
      }
    });

    test("keeps today's series actions on a tablet", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);
      const state = await boxOf(readingState(page));

      expect(state.height).toBeGreaterThan(BUTTON_HEIGHT[platform]);
    });

    test("opens the details from a row with a chevron", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      const chevron = DETAILS_CHEVRON[platform];

      await openSeries(page);
      await expect(details(page).locator("[data-icon]").last()).toHaveAttribute(
        "data-icon",
        chevron.closed,
      );
      await details(page).click();

      await expect(details(page)).toHaveAttribute("aria-expanded", "true");
      await expect(details(page).locator("[data-icon]").last()).toHaveAttribute(
        "data-icon",
        chevron.open,
      );
    });

    test("rings the details row inside its plate when focused from the keyboard", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      await details(page).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");

      await expect(details(page)).toBeFocused();
      await expect(details(page)).toHaveCSS("outline-style", "solid");
      expect(
        parseFloat(
          await details(page).evaluate(
            (row) => getComputedStyle(row).outlineOffset,
          ),
        ),
      ).toBeLessThan(0);
    });

    test("truncates a long reading state inside the narrowest window at the largest text", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      await page.addInitScript(() => {
        window.localStorage.setItem("omnileaf.language", "en-XA");
      });
      await page.setViewportSize(NARROWEST_WINDOW);
      await setTextScale(page, LARGEST_TEXT_SCALE);

      await openSeries(page);
      const state = page
        .getByRole("region", { name: /⟦/ })
        .first()
        .getByRole("button", { name: /^⟦Ŕéáðíñĝ šţáţé/ });
      const box = await boxOf(state);

      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(NARROWEST_WINDOW.width);
    });

    test("keeps today's details button on a tablet", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);

      await expect(details(page).locator("[data-icon]")).toHaveCount(0);
    });

    test("shows the cover on the continue card above the phone's own main button", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const cover = await boxOf(
        continueCard(page).locator("[data-continue-cover]"),
      );
      const start = await boxOf(continueCard(page).getByRole("link"));

      expect(cover.width).toBeCloseTo(CONTINUE_COVER_WIDTH[platform], 0);
      expect(start.height).toBeCloseTo(CONTINUE_HEIGHT[platform], 0);
      expect(start.y).toBeGreaterThan(cover.y + cover.height);
    });

    test("puts Continue straight under the name block on an Android phone, before the reading state", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const cover = await boxOf(
        page
          .getByRole("region", { name: "About this series" })
          .getByRole("img", { name: /^Cover of/ }),
      );
      const card = await boxOf(continueCard(page));
      const state = await boxOf(readingState(page));

      expect(card.y - (cover.y + cover.height)).toBeCloseTo(16, 0);
      expect(state.y - (card.y + card.height)).toBeCloseTo(24, 0);
    });

    test("keeps an Android tablet's series top as it was: Continue outside the name block and the linked folder alone", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);
      const about = page.getByRole("region", { name: "About this series" });

      await expect(continueCard(page)).toBeVisible();
      await expect(about.getByRole("region", { name: "Up next" })).toHaveCount(
        0,
      );
      await expect(
        about.getByRole("img", { name: "Folder" }).locator(".."),
      ).toHaveText(SERIES_FOLDER);
    });

    test("keeps Continue below the details on an iPhone", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios") {
        test.skip();
        return;
      }

      await openSeries(page);
      const card = await boxOf(continueCard(page));
      const row = await boxOf(details(page));

      expect(card.y).toBeGreaterThan(row.y + row.height);
    });

    test("spaces an Android phone's continue card 12px a line around a 4px bar", async ({
      page,
      platform,
    }) => {
      if (platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);
      const card = continueCard(page);
      const title = await boxOf(card.getByRole("heading"));
      const where = await boxOf(card.locator("p").first());
      const bar = await boxOf(card.getByRole("progressbar"));
      const count = await boxOf(card.locator("p").last());
      const start = await boxOf(card.getByRole("link"));

      const gaps = [
        where.y - (title.y + title.height),
        bar.y - (where.y + where.height),
        count.y - (bar.y + bar.height),
        start.y - (count.y + count.height),
      ];

      expect(bar.height).toBeCloseTo(4, 0);
      for (const gap of gaps) {
        expect(gap).toBeCloseTo(12, 0);
      }
    });

    test("draws a book in the continue card's cover slot when the series has no cover", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);

      await expect(
        continueCard(page).locator(
          "[data-continue-cover] :is(svg, [data-icon])",
        ),
      ).toBeVisible();
    });

    test("keeps the continue card without its cover on a tablet", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);

      await expect(continueCard(page)).toBeVisible();
      await expect(
        continueCard(page).locator("[data-continue-cover]"),
      ).toHaveCount(0);
    });

    test("colours a creator's name as the phone's own plain link, with no underline", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }

      await openSeries(page);

      await expect(creatorLink(page)).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-plain"),
      );
      await expect(creatorLink(page)).toHaveCSS("text-decoration-line", "none");
    });

    test("keeps a creator's name underlined on a tablet", async ({
      page,
      platform,
    }) => {
      if (platform !== "ios" && platform !== "android") {
        test.skip();
        return;
      }
      await page.setViewportSize(TABLET);

      await openSeries(page);

      await expect(creatorLink(page)).toHaveCSS(
        "text-decoration-line",
        "underline",
      );
    });
  },
);
