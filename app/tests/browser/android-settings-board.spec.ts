import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
} from "./fixtures.ts";

test.use({ backend: { ...DEFAULT_BACKEND } });

const TITLE_BELOW_BAR = 4;
const INTRO_TYPE = { size: "14px", lineHeight: "20px" } as const;

const SUB_PAGES = [
  "/settings/storage",
  "/settings/about",
  "/settings/privacy/permissions",
  "/settings/library/tags",
] as const;

const INTROS = [
  {
    route: "/settings/privacy/screenshot-mode",
    text: /^Swaps names and covers for stand-ins/,
  },
  {
    route: "/settings/about/report",
    text: /^Nothing is sent until you choose/,
  },
  {
    route: "/settings/about/reports",
    text: /^Each report has a random code/,
  },
  {
    route: "/settings/advanced/animations",
    text: /^All four are on until you turn them off/,
  },
] as const;

const THREE_LINE_ROW = 88;
const THREE_LINE_PADDING = 12;

const THREE_LINE_ROWS = [
  {
    route: "/settings/privacy/screenshot-mode",
    name: "Blank the pages in the reader",
  },
  { route: "/settings/advanced/animations", name: "Navigation" },
] as const;

function topAppBar(page: Page): Locator {
  return page.getByRole("main").locator("[data-title-bar]");
}

async function barBottom(page: Page): Promise<number> {
  const bar = await boxOf(topAppBar(page));
  return bar.y + bar.height;
}

test.describe(
  "the Settings pages on an Android phone, as their boards draw them",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("starts the Settings list right under its top app bar", async ({
      page,
    }) => {
      await page.goto("/settings");
      const heading = await boxOf(page.getByRole("heading", { name: "App" }));

      expect(heading.y).toBeCloseTo(await barBottom(page), 0);
    });

    for (const route of SUB_PAGES) {
      test(`sets ${route}'s large title 4px under its top app bar`, async ({
        page,
      }) => {
        await page.goto(route);
        const title = await boxOf(page.getByRole("heading", { level: 1 }));

        expect(title.y - (await barBottom(page))).toBeCloseTo(
          TITLE_BELOW_BAR,
          0,
        );
      });
    }

    test("draws the Settings rows' leading icons in the muted colour", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page.getByRole("link", { name: /General/ });
      const summary = row.getByText(/opens to/);
      const icon = row.locator("[data-icon]");

      await expect(icon).toHaveCSS(
        "color",
        await summary.evaluate((element) => getComputedStyle(element).color),
      );
    });

    for (const { route, text } of INTROS) {
      test(`sets ${route}'s intro at 14/20`, async ({ page }) => {
        await page.goto(route);
        const intro = page.getByText(text);

        await expect(intro).toHaveCSS("font-size", INTRO_TYPE.size);
        await expect(intro).toHaveCSS("line-height", INTRO_TYPE.lineHeight);
      });
    }
  },
);

test.describe(
  "Permissions on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("lists only the permissions Omnileaf can hold on Android, local network with its state", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const rows = page
        .getByRole("list", { name: "Permissions" })
        .getByRole("listitem");
      const localNetwork = rows.filter({ hasText: "Local network" });

      await expect(rows).toHaveCount(3);
      await expect(localNetwork.locator("[data-slot=state]")).toHaveText(
        "Not asked yet",
      );
      await expect(page.getByText("Camera")).toHaveCount(0);
    });

    test("sets Open Android settings as a one-line row, a 24px gear before words 56px in", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const row = page.getByRole("button", { name: /Open Android settings/ });
      const gear = await boxOf(row.locator("[data-icon=settings]"));
      const words = await boxOf(
        row.getByText("Open Android settings", { exact: true }),
      );

      await expect(row).toHaveAccessibleName("Open Android settings");
      expect((await boxOf(row)).height).toBeCloseTo(56, 0);
      expect(gear).toMatchObject({ x: 16, width: 24, height: 24 });
      expect(words.x).toBeCloseTo(56, 0);
    });

    test("sets each permission's state in 11/16 type, centred on its row", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/permissions");
      const row = page
        .getByRole("list", { name: "Permissions" })
        .getByRole("listitem")
        .filter({ hasText: "Notifications" });
      const state = row.locator("[data-slot=state]");
      const rowBox = await boxOf(row);
      const stateBox = await boxOf(state);

      await expect(state).toHaveCSS("font-size", "11px");
      await expect(state).toHaveCSS("line-height", "16px");
      expect(stateBox.y + stateBox.height / 2).toBeCloseTo(
        rowBox.y + rowBox.height / 2,
        0,
      );
    });
  },
);

test.describe(
  "Storage on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("sets each cache as a 72px row with Clear 24px in from the end", async ({
      page,
    }) => {
      await page.goto("/settings/storage");
      const clear = page.getByRole("button", { name: "Clear Covers" });
      const row = clear.locator("xpath=..");
      const rowBox = await boxOf(row);
      const clearBox = await boxOf(clear);

      expect(rowBox.height).toBeCloseTo(72, 0);
      expect(
        rowBox.x + rowBox.width - (clearBox.x + clearBox.width),
      ).toBeCloseTo(24, 0);
    });
  },
);

test.describe(
  "the Settings pages on an Android tablet, which keeps its own look",
  { tag: "@native" },
  () => {
    test.use({
      viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 },
      backend: {
        ...DEFAULT_BACKEND,
        libraryTags: () => [{ name: "Sea", seriesCount: 3 }],
      },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's tablet look");
    });

    test("keeps the Settings rows' leading icons in the text colour", async ({
      page,
    }) => {
      await page.goto("/settings");
      const row = page.getByRole("link", { name: /General/ });

      await expect(row.locator("[data-icon]")).toHaveCSS(
        "color",
        await row
          .getByText("General", { exact: true })
          .evaluate((element) => getComputedStyle(element).color),
      );
    });

    test("keeps the intros in 13px type", async ({ page }) => {
      await page.goto("/settings/about/report");

      await expect(
        page.getByText(/^Nothing is sent until you choose/),
      ).toHaveCSS("font-size", "13px");
    });

    test("keeps every permission row", async ({ page }) => {
      await page.goto("/settings/privacy/permissions");

      await expect(
        page.getByRole("list", { name: "Permissions" }).getByRole("listitem"),
      ).toHaveCount(4);
    });

    test("keeps Manage tags' 48px row buttons", async ({ page }) => {
      await page.goto("/settings/library/tags");
      const rename = page.getByRole("button", { name: /^Rename / }).first();

      expect(await boxOf(rename)).toMatchObject({ width: 48, height: 48 });
    });

    test("keeps Screenshot mode's main switch edge to edge", async ({
      page,
    }) => {
      await page.goto("/settings/privacy/screenshot-mode");
      const main = page
        .getByRole("switch", { name: "Screenshot mode" })
        .first();
      const group = await boxOf(main.locator("xpath=../.."));

      expect((await boxOf(main)).x).toBeLessThan(group.x);
    });

    test("keeps Report a problem's row icons in the text colour, its 40px Send and 14px hint", async ({
      page,
    }) => {
      await page.goto("/settings/about/report");
      const row = page
        .getByRole("region", { name: "What's included" })
        .getByRole("listitem")
        .first();
      const send = page.getByRole("button", { name: "Send to Omnileaf" });

      await expect(row.locator("[data-icon]").first()).toHaveCSS(
        "color",
        await row
          .getByText("Version and device", { exact: true })
          .evaluate((element) => getComputedStyle(element).color),
      );
      expect((await boxOf(send)).height).toBeCloseTo(40, 0);
      await expect(page.getByText(/^Used only to answer you/)).toHaveCSS(
        "font-size",
        "14px",
      );
    });

    test("keeps Your reports in an inset card", async ({ page }) => {
      await page.addInitScript(
        (kept) => {
          window.localStorage.setItem("omnileaf.yourReports", kept);
        },
        JSON.stringify([{ code: "R-2QX9", madeAtMs: 1760551500000 }]),
      );
      await page.goto("/settings/about/reports");
      const list = await boxOf(
        page.getByRole("list", { name: "Your reports" }),
      );

      expect(list.x).toBeGreaterThan(0);
    });

    test("keeps Language's 48px rows and 13px system language", async ({
      page,
    }) => {
      await page.goto("/settings/general/language");
      const english = page.getByRole("radio", { name: "English", exact: true });
      const systemName = page
        .getByRole("radio", { name: /Use the system language/ })
        .locator("[lang]");

      expect((await boxOf(english)).height).toBeCloseTo(48, 0);
      await expect(systemName).toHaveCSS("font-size", "13px");
    });

    test("keeps the licences on 48px rows", async ({ page }) => {
      await page.goto("/settings/about/licences");
      const row = page
        .locator('main a[href^="/settings/about/licences/"]')
        .first();

      expect((await boxOf(row)).height).toBeCloseTo(48, 0);
    });

    test("keeps Animations' 16px intro and 13px Reduce motion note", async ({
      page,
    }) => {
      await page.goto("/settings/advanced/animations");

      await expect(
        page.getByText(/^All four are on until you turn them off/),
      ).toHaveCSS("font-size", "16px");
      await expect(page.getByText(/^Reduce motion in your/)).toHaveCSS(
        "font-size",
        "13px",
      );
    });

    test("keeps a wrapped switch row's 8px padding at the largest text size", async ({
      page,
    }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/settings/privacy/screenshot-mode");
      const row = page.getByRole("switch", {
        name: /^Blank the pages in the reader/,
      });
      const words = await boxOf(
        row.locator("[id$=-label]").locator("xpath=.."),
      );

      expect(words.y - (await boxOf(row)).y).toBeCloseTo(8, 0);
    });

    test("keeps Storage's bar parts free to shrink to nothing", async ({
      page,
    }) => {
      await page.goto("/settings/storage");
      const part = page.getByRole("meter").locator(":scope > span").first();

      await expect(part).toHaveCSS("min-width", "auto");
    });

    test("keeps Storage's cache rows 70px tall", async ({ page }) => {
      await page.goto("/settings/storage");
      const row = page
        .getByRole("button", { name: "Clear Covers" })
        .locator("xpath=..");

      expect((await boxOf(row)).height).toBeCloseTo(70, 0);
    });
  },
);

test.describe(
  "Animations on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
    });

    test("runs the switches right under the intro", async ({ page }) => {
      await page.goto("/settings/advanced/animations");
      const intro = await boxOf(
        page.getByText(/^All four are on until you turn them off/),
      );
      const first = await boxOf(page.getByRole("switch").first());

      expect(first.y - (intro.y + intro.height)).toBeCloseTo(0, 0);
    });

    test("sets the Reduce motion note as a list footer, a 24px icon before 14/20 words 56px in", async ({
      page,
    }) => {
      await page.goto("/settings/advanced/animations");
      const words = page.getByText(/^Reduce motion in your phone/);
      const icon = await boxOf(page.locator("main [data-icon=info]"));
      const last = await boxOf(page.getByRole("switch").last());
      const wordsBox = await boxOf(words);
      const pageTurns = page.getByText(/^Page turns are set/);

      await expect(words).toHaveCSS("font-size", "14px");
      await expect(words).toHaveCSS("line-height", "20px");
      await expect(pageTurns).toHaveCSS("font-size", "14px");
      expect(icon).toMatchObject({ x: 16, width: 24, height: 24 });
      expect(wordsBox.x).toBeCloseTo(56, 0);
      expect(wordsBox.y - (last.y + last.height)).toBeCloseTo(8, 0);
      expect(
        (await boxOf(pageTurns)).y - (wordsBox.y + wordsBox.height),
      ).toBeCloseTo(16, 0);
    });
  },
);

async function threeLineRow(page: Page, name: string) {
  const row = page.getByRole("switch", { name: new RegExp(`^${name}`) });
  const words = row.locator("[id$=-label]").locator("xpath=..");
  const track = row.locator(":scope > span").last();
  return {
    row: await boxOf(row),
    title: await boxOf(row.locator("[id$=-label]")),
    words: await boxOf(words),
    track: await boxOf(track),
  };
}

test.describe(
  "three-line settings rows on an Android phone, as the boards draw them",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings rows");
    });

    for (const { route, name } of THREE_LINE_ROWS) {
      test(`sets ${name} on ${route} 88px tall, its words and switch 12px from the top`, async ({
        page,
      }) => {
        await page.goto(route);
        const { row, title, track } = await threeLineRow(page, name);

        expect(row.height).toBeCloseTo(THREE_LINE_ROW, 0);
        expect(title.y - row.y).toBeCloseTo(THREE_LINE_PADDING, 0);
        expect(track.y).toBeCloseTo(title.y, 0);
      });

      test(`grows ${name} on ${route} around its words at the largest text size`, async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.goto(route);
        const { row, words } = await threeLineRow(page, name);

        expect(words.y - row.y).toBeCloseTo(THREE_LINE_PADDING, 0);
        expect(row.y + row.height - (words.y + words.height)).toBeCloseTo(
          THREE_LINE_PADDING,
          0,
        );
      });
    }

    test("keeps a two-line switch row 72px", async ({ page }) => {
      await page.goto("/settings/privacy/screenshot-mode");
      const label = await boxOf(
        page.getByRole("switch", { name: /^Screenshot mode label/ }),
      );

      expect(label.height).toBeCloseTo(72, 0);
    });
  },
);
