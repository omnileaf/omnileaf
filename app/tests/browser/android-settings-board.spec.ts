import type { Locator, Page } from "@playwright/test";

import {
  boxOf,
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  test,
  tokenColour,
} from "./fixtures.ts";
import { ANDROID_SCREENS } from "./android-screens.ts";
import {
  settingRowLines,
  THREE_LINE_PADDING,
  THREE_LINES,
} from "./setting-row-lines.ts";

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

    test("sets the Settings list's section headings as title small, tracked 0.1px", async ({
      page,
    }) => {
      await page.goto("/settings");
      const heading = page.getByRole("heading", { name: "App" });

      await expect(heading).toHaveCSS("font-size", "14px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS("letter-spacing", "0.1px");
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
  },
);

test.describe(
  "Permissions on an Android phone, as its board draws it",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings pages");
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

for (const { name: held, viewport } of ANDROID_SCREENS) {
  test.describe(
    `the parts of the Settings pages on an Android ${held}`,
    { tag: "@native" },
    () => {
      if (viewport !== undefined) {
        test.use({ viewport });
      }
      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          libraryTags: () => [{ name: "Sea", seriesCount: 3 }],
        },
      });

      test.beforeEach(({ platform }) => {
        test.skip(platform !== "android", "Android's settings pages");
      });

      test("draws the Settings rows' leading icons in the muted colour", async ({
        page,
      }) => {
        await page.goto("/settings");
        const row = page.getByRole("link", { name: /General/ });

        await expect(row.locator("[data-icon]").first()).toHaveCSS(
          "color",
          await tokenColour(page, "--color-muted"),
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

      test("draws Manage tags' row buttons 40px", async ({ page }) => {
        await page.goto("/settings/library/tags");
        const rename = page.getByRole("button", { name: /^Rename / }).first();

        expect(await boxOf(rename)).toMatchObject({ width: 40, height: 40 });
      });

      test("sets Screenshot mode's main switch inside its card", async ({
        page,
      }) => {
        await page.goto("/settings/privacy/screenshot-mode");
        const main = page
          .getByRole("switch", { name: "Screenshot mode" })
          .first();
        const group = await boxOf(main.locator("xpath=../.."));

        expect((await boxOf(main)).x).toBeGreaterThanOrEqual(group.x);
      });

      test("draws Report a problem's row icons muted, its Send 56px and its hint at 12px", async ({
        page,
      }) => {
        await page.goto("/settings/about/report");
        const row = page
          .getByRole("region", { name: "What’s included" })
          .getByRole("listitem")
          .first();
        const send = page.getByRole("button", { name: "Send to Omnileaf" });

        await expect(row.locator("[data-icon]").first()).toHaveCSS(
          "color",
          await tokenColour(page, "--color-muted"),
        );
        expect((await boxOf(send)).height).toBeCloseTo(56, 0);
        await expect(page.getByText(/^Used only to answer you/)).toHaveCSS(
          "font-size",
          "12px",
        );
      });

      test("draws Language's one-line rows 56px, the system language at 14px", async ({
        page,
      }) => {
        await page.goto("/settings/general/language");
        const english = page.getByRole("radio", {
          name: "English",
          exact: true,
        });
        const systemName = page
          .getByRole("radio", { name: /Use the system language/ })
          .locator("[lang]");

        expect((await boxOf(english)).height).toBeCloseTo(56, 0);
        await expect(systemName).toHaveCSS("font-size", "14px");
      });

      test("draws the licences on 56px rows", async ({ page }) => {
        await page.goto("/settings/about/licences");
        const row = page
          .locator('main a[href^="/settings/about/licences/"]')
          .first();

        expect((await boxOf(row)).height).toBeCloseTo(56, 0);
      });

      test("pads a wrapped switch row 12px at the largest text size", async ({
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

        expect(words.y - (await boxOf(row)).y).toBeCloseTo(12, 0);
      });

      test("draws every part of Storage's bar, 4px at the least", async ({
        page,
      }) => {
        await page.goto("/settings/storage");
        const part = page.getByRole("meter").locator(":scope > span").first();

        await expect(part).toHaveCSS("min-width", "4px");
      });

      test("draws Storage's cache rows 72px, Clear 24px in from the end", async ({
        page,
      }) => {
        await page.goto("/settings/storage");
        const clear = page.getByRole("button", { name: "Clear Covers" });
        const row = await boxOf(clear.locator("xpath=.."));
        const button = await boxOf(clear);

        expect(row.height).toBeCloseTo(72, 0);
        expect(row.x + row.width - (button.x + button.width)).toBeCloseTo(
          24,
          0,
        );
      });
    },
  );
}

test.describe("Your reports on an Android tablet", { tag: "@native" }, () => {
  test.use({ viewport: { width: MEDIUM_MIN_WIDTH + 100, height: 1000 } });

  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's tablet layout");
  });

  test("stand in an inset card", async ({ page }) => {
    await page.addInitScript(
      (kept) => {
        window.localStorage.setItem("omnileaf.yourReports", kept);
      },
      JSON.stringify([{ code: "R-2QX9", madeAtMs: 1760551500000 }]),
    );
    await page.goto("/settings/about/reports");
    const list = await boxOf(page.getByRole("list", { name: "Your reports" }));

    expect(list.x).toBeGreaterThan(0);
  });
});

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
      const icon = await boxOf(page.locator("main [data-icon=info]:visible"));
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

function switchRow(page: Page, name: string): Locator {
  return page.getByRole("switch", { name: new RegExp(`^${name}`) });
}

test.describe(
  "three-line settings rows on an Android phone, as the boards draw them",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's settings rows");
    });

    for (const { route, name } of THREE_LINE_ROWS) {
      test(`sets ${name} on ${route} as a three-line row, its words and switch 12px from the top`, async ({
        page,
      }) => {
        await page.goto(route);
        const { row, title, track, lines, linesHeight } = await settingRowLines(
          switchRow(page, name),
        );

        expect(lines).toBeGreaterThanOrEqual(THREE_LINES);
        expect(row.height).toBeCloseTo(linesHeight + 2 * THREE_LINE_PADDING, 0);
        expect(title.y - row.y).toBeCloseTo(THREE_LINE_PADDING, 0);
        expect(track.y).toBeCloseTo(title.y, 0);
      });

      test(`grows ${name} on ${route} around its words at the largest text size`, async ({
        page,
      }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.goto(route);
        const { row, words } = await settingRowLines(switchRow(page, name));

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
