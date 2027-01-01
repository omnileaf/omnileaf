import type { Locator, Page, ViewportSize } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import {
  EXPANDED_MIN_WIDTH,
  expect,
  settle,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { waitForTheBook } from "./reader-book.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pressBack } from "./shell-backs.ts";

const SERIES_PAGE = `/series/${sampleSeriesId(4)}`;
const READER = `/read/${sampleBookId(4, 3)}`;
const NEXT_READER = `/read/${sampleBookId(4, 4)}`;
const ANOTHER_READER = `/read/${sampleBookId(4, 5)}`;
const PORTRAIT = { width: 412, height: 892 };
const SMALL_PORTRAIT = { width: 320, height: 640 };
const SMALL_SIDEWAYS = { width: 640, height: 320 };
const PHONE_SIDEWAYS = { width: 952, height: 426 };
const NARROWEST_WITH_A_SIDE_PANEL = { width: EXPANDED_MIN_WIDTH, height: 400 };
const TABLET_SIDEWAYS = { width: 1280, height: 800 };
const HALFWAY = 0.5;
const PAST_HALFWAY = 0.7;

const PANELS = [
  { name: "Reading settings", opener: "Reading settings" },
  { name: "Jump to a book", opener: /Jump to a book$/u },
] as const;
const [SETTINGS, JUMP_LIST] = PANELS;
const SIDEWAYS_PHONES = [
  { name: "a phone on its side", screen: PHONE_SIDEWAYS },
  {
    name: "the narrowest screen with a side panel",
    screen: NARROWEST_WITH_A_SIDE_PANEL,
  },
] as const;
const SIDE_SCREENS = [
  ...SIDEWAYS_PHONES,
  { name: "a tablet on its side", screen: TABLET_SIDEWAYS },
] as const;

type Panel = (typeof PANELS)[number];

const backSwipes = new BackSwipes();
const onAndroid = freshSampleLibraryOn("android");
const onIos = freshSampleLibraryOn("ios");

async function openTheBookOn(page: Page, screen: ViewportSize): Promise<void> {
  await serveSampleArt(page);
  await page.setViewportSize(screen);
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
  await followInApp(page, SERIES_PAGE);
  await followInApp(page, READER);
  await waitForTheBook(page);
}

/** A phone on its side keeps the upright phone's sheet for the list of books. */
function panelRole(page: Page, panel: Panel): "complementary" | "dialog" {
  const { width, height } = viewportOf(page);
  const hasRoomBeside = width >= EXPANDED_MIN_WIDTH;
  const isTablet = height >= TABLET_SIDEWAYS.height;
  return hasRoomBeside && (panel === SETTINGS || isTablet)
    ? "complementary"
    : "dialog";
}

function shownPanel(
  page: Page,
  panel: Panel,
  role = panelRole(page, panel),
): Locator {
  return page.getByRole(role, { name: panel.name, exact: true });
}

/** Focuses the button first: the controls go a few seconds after the book opens, and focus brings and keeps them. */
async function openPanel(
  page: Page,
  panel: Panel,
  role = panelRole(page, panel),
): Promise<Locator> {
  const opener = page
    .locator("main > header")
    .getByRole("button", { name: panel.opener });
  await opener.focus();
  await opener.click();
  const shown = shownPanel(page, panel, role);
  await expect(shown).toBeVisible();
  await settle(shown);
  return shown;
}

async function expectBackLeavesTheBook(page: Page): Promise<void> {
  expect(await pressBack(page)).toEqual([true]);
  await expect(page).toHaveURL(SERIES_PAGE);
}

test.beforeEach(() => {
  backSwipes.forget();
  onAndroid.startAfresh();
  onIos.startAfresh();
});

test.describe(
  "Back with a panel open beside the page on Android",
  { tag: "@native" },
  () => {
    test.use({
      backend: { ...onAndroid.backend, watchBackSwipes: backSwipes.watch },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android follows the page's history");
    });

    for (const panel of PANELS) {
      for (const { name, screen } of SIDE_SCREENS) {
        test(`closes only ${panel.name} on ${name}, then leaves the book`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          const shown = await openPanel(page, panel);

          expect(await pressBack(page)).toEqual([true]);

          await expect(shown).toHaveCount(0);
          await expect(page).toHaveURL(READER);
          await expectBackLeavesTheBook(page);
        });
      }

      test(`closes only ${panel.name} on an upright phone, then leaves the book`, async ({
        page,
      }) => {
        await openTheBookOn(page, PORTRAIT);
        const shown = await openPanel(page, panel);

        expect(await pressBack(page)).toEqual([true]);

        await expect(shown).toHaveCount(0);
        await expect(page).toHaveURL(READER);
        await expectBackLeavesTheBook(page);
      });

      test(`keeps the book still while a back swipe belongs to ${panel.name}`, async ({
        page,
      }) => {
        await openTheBookOn(page, PHONE_SIDEWAYS);
        const shown = await openPanel(page, panel);

        await backSwipes.send(started(), moved(HALFWAY));

        const main = page.getByRole("main");
        await expect(main.locator("xpath=..")).toHaveCSS("transform", "none");
        await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
        await backSwipes.send({ kind: "cancelled" });
        await expect(shown).toBeVisible();
      });

      for (const { name, close } of [
        {
          name: "Escape",
          close: (page: Page) => page.keyboard.press("Escape"),
        },
        {
          name: "its own button",
          close: (page: Page) =>
            shownPanel(page, panel)
              .getByRole("button", { name: /^Close/u })
              .click(),
        },
      ]) {
        test(`leaves no extra step back once ${panel.name} is closed with ${name}`, async ({
          page,
        }) => {
          await openTheBookOn(page, PHONE_SIDEWAYS);
          const shown = await openPanel(page, panel);

          await close(page);

          await expect(shown).toHaveCount(0);
          await expect(page).toHaveURL(READER);
          await expectBackLeavesTheBook(page);
        });
      }

      for (const [from, to, turned] of [
        [PORTRAIT, PHONE_SIDEWAYS, "its side"],
        [
          SMALL_PORTRAIT,
          SMALL_SIDEWAYS,
          "its side, too small for a side panel",
        ],
        [PHONE_SIDEWAYS, PORTRAIT, "its end"],
      ] as const) {
        test(`closes ${panel.name} that was open as the phone turned on ${turned}`, async ({
          page,
        }) => {
          await openTheBookOn(page, from);
          await openPanel(page, panel);
          await page.setViewportSize(to);
          const shown = shownPanel(page, panel);
          await expect(shown).toBeVisible();
          await settle(shown);

          expect(await pressBack(page)).toEqual([true]);

          await expect(shown).toHaveCount(0);
          await expect(page).toHaveURL(READER);
          await expectBackLeavesTheBook(page);
        });
      }
    }

    test("closes the panel opened over another one, then leaves the book", async ({
      page,
    }) => {
      await openTheBookOn(page, TABLET_SIDEWAYS);
      const settings = await openPanel(page, SETTINGS);
      const list = await openPanel(page, JUMP_LIST);
      await expect(settings).toHaveCount(0);

      expect(await pressBack(page)).toEqual([true]);

      await expect(list).toHaveCount(0);
      await expect(settings).toHaveCount(0);
      await expect(page).toHaveURL(READER);
      await expectBackLeavesTheBook(page);
    });

    test("closes a menu open in the panel, then the panel, then the book", async ({
      page,
    }) => {
      await openTheBookOn(page, PHONE_SIDEWAYS);
      const settings = await openPanel(page, SETTINGS);
      await settings.getByRole("combobox").first().click();
      const menu = page.getByRole("listbox");
      await expect(menu).toBeVisible();

      expect(await pressBack(page)).toEqual([true]);
      await expect(menu).toHaveCount(0);
      await expect(settings).toBeVisible();

      expect(await pressBack(page)).toEqual([true]);
      await expect(settings).toHaveCount(0);
      await expect(page).toHaveURL(READER);
      await expectBackLeavesTheBook(page);
    });

    for (const panel of PANELS) {
      test(`leaves for the series on one tap of the way back with ${panel.name} open`, async ({
        page,
      }) => {
        await openTheBookOn(page, TABLET_SIDEWAYS);
        await openPanel(page, panel);

        await page
          .locator("main > header")
          .getByRole("link", { name: /^Back/u })
          .click();

        await expect(page).toHaveURL(SERIES_PAGE);
        expect(await pressBack(page)).toEqual([true]);
        await expect(page).toHaveURL("/");
      });

      test(`goes from the next book to the series once ${panel.name}, open on the way there, is gone`, async ({
        page,
      }) => {
        await openTheBookOn(page, TABLET_SIDEWAYS);
        const shown = await openPanel(page, panel);

        await page.getByRole("link", { name: /^Next chapter/u }).click();
        await expect(page).toHaveURL(NEXT_READER);
        await waitForTheBook(page);
        if (await shown.isVisible()) {
          expect(await pressBack(page)).toEqual([true]);
          await expect(shown).toHaveCount(0);
          await expect(page).toHaveURL(NEXT_READER);
        }

        await expectBackLeavesTheBook(page);
      });
    }

    test("goes from a book picked in the list to the series, without the list on the way", async ({
      page,
    }) => {
      await openTheBookOn(page, PHONE_SIDEWAYS);
      const list = await openPanel(page, JUMP_LIST);

      await list.locator(`a[href="${ANOTHER_READER}"]`).click();
      await expect(page).toHaveURL(ANOTHER_READER);
      await waitForTheBook(page);

      await expect(list).toHaveCount(0);
      await expectBackLeavesTheBook(page);
    });
  },
);

test.describe(
  "swiping back with a sheet open on an iPhone",
  { tag: "@native" },
  () => {
    test.use({
      backend: { ...onIos.backend, watchBackSwipes: backSwipes.watch },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "ios", "the edge swipe is the iPhone's");
    });

    for (const panel of PANELS) {
      for (const { name, screen } of [
        { name: "an upright phone", screen: PORTRAIT },
        ...SIDEWAYS_PHONES,
      ]) {
        test(`closes only ${panel.name} on ${name}, then leaves the book`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          const shown = await openPanel(page, panel, "dialog");
          const swipeAway = () =>
            backSwipes.send(
              { kind: "moved", progress: PAST_HALFWAY },
              { kind: "released", progress: PAST_HALFWAY, velocity: 0 },
            );

          await swipeAway();

          await expect(shown).toHaveCount(0);
          await expect(page).toHaveURL(READER);

          await swipeAway();
          await expect(page).toHaveURL(SERIES_PAGE);
        });
      }
    }
  },
);
