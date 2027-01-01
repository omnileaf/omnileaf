import type { Locator, Page, ViewportSize } from "@playwright/test";

import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes, moved, started } from "./back-swipe.ts";
import { expect, settle, test } from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { READER_MORE, waitForTheBook } from "./reader-book.ts";
import { freshSampleLibraryOn, serveSampleArt } from "./screens.ts";
import { pressBack } from "./shell-backs.ts";

const SERIES_PAGE = `/series/${sampleSeriesId(4)}`;
const READER = `/read/${sampleBookId(4, 3)}`;
const NEXT_READER = `/read/${sampleBookId(4, 4)}`;
const PORTRAIT = { width: 412, height: 892 };
const PHONE_SIDEWAYS = { width: 952, height: 426 };
const TABLET_SIDEWAYS = { width: 1280, height: 800 };
const SCREENS = [
  { name: "an upright phone", screen: PORTRAIT },
  { name: "a phone on its side", screen: PHONE_SIDEWAYS },
] as const;
const VIEWS = [
  { view: "Guided panels", goesOn: false },
  { view: "Split spread", goesOn: true },
] as const;
const HALFWAY = 0.5;
const SCREENSHOT_MODE_KEYS = "Control+Shift+H";

type View = (typeof VIEWS)[number]["view"];

const backSwipes = new BackSwipes();
const onAndroid = freshSampleLibraryOn("android");

async function openTheBookOn(page: Page, screen: ViewportSize): Promise<void> {
  await serveSampleArt(page);
  await page.setViewportSize(screen);
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
  await followInApp(page, SERIES_PAGE);
  await followInApp(page, READER);
  await waitForTheBook(page);
}

/** The view is on for as long as its bar offers the way out of it. */
function wayOut(page: Page): Locator {
  return page.getByRole("button", { name: "Full page", exact: true });
}

/** Focuses a button of the bar first: the controls go a few seconds after the book opens, and focus brings and keeps them. */
async function pressControl(control: Locator): Promise<void> {
  await control.focus();
  await control.click();
}

async function pickFromMore(
  page: Page,
  view: View | "Full page",
): Promise<void> {
  await pressControl(page.getByRole("button", { name: READER_MORE }));
  const more = page.getByRole("dialog").or(page.getByRole("menu")).first();
  await settle(more);
  await more.getByText(view, { exact: true }).click();
  await expect(more).toHaveCount(0);
}

async function choose(page: Page, view: View): Promise<void> {
  await pickFromMore(page, view);
  await expect(wayOut(page)).toBeVisible();
}

async function openSettings(page: Page): Promise<Locator> {
  await pressControl(
    page
      .locator("main > header")
      .getByRole("button", { name: "Reading settings" }),
  );
  const settings = page
    .getByRole("dialog", { name: "Reading settings" })
    .or(page.getByRole("complementary", { name: "Reading settings" }));
  await expect(settings).toBeVisible();
  await settle(settings);
  return settings;
}

/** Settings beside a strip offer the mode as a row that opens its own choices, and as a menu elsewhere. */
async function readAs(
  page: Page,
  settings: Locator,
  mode: "Long strip" | "Left to right",
): Promise<void> {
  const name = new RegExp(`^${mode}`, "u");
  await settings
    .getByRole("combobox", { name: "Reading mode" })
    .or(settings.getByRole("button", { name: /^Reading mode/u }))
    .click();
  await page
    .getByRole("option", { name })
    .or(page.getByRole("radio", { name }))
    .click();
  await expect(page.locator("[data-strip]")).toHaveCount(
    mode === "Long strip" ? 1 : 0,
  );
}

async function expectBackClosesSettingsThenTheViewThenTheBook(
  page: Page,
  settings: Locator,
): Promise<void> {
  expect(await pressBack(page)).toEqual([true]);
  await expect(settings).toHaveCount(0);
  await expect(wayOut(page)).toBeVisible();
  await expectBackLeavesTheView(page);
  await expectBackLeavesTheBook(page);
}

async function expectBackLeavesTheView(
  page: Page,
  book = READER,
): Promise<void> {
  expect(await pressBack(page)).toEqual([true]);
  await expect(wayOut(page)).toHaveCount(0);
  await expect(page).toHaveURL(book);
}

async function expectBackLeavesTheBook(page: Page): Promise<void> {
  expect(await pressBack(page)).toEqual([true]);
  await expect(page).toHaveURL(SERIES_PAGE);
}

test.beforeEach(() => {
  backSwipes.forget();
  onAndroid.startAfresh();
});

test.describe(
  "Back while a page is read in parts on Android",
  { tag: "@native" },
  () => {
    test.use({
      backend: { ...onAndroid.backend, watchBackSwipes: backSwipes.watch },
    });

    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android follows the page's history");
    });

    for (const { view, goesOn } of VIEWS) {
      for (const { name, screen } of SCREENS) {
        test(`shows the full page after ${view} on ${name}, then leaves the book`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          await choose(page, view);

          await expectBackLeavesTheView(page);
          await expectBackLeavesTheBook(page);
        });

        test(`closes settings open over ${view} on ${name} first`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          await choose(page, view);
          const settings = await openSettings(page);

          await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
        });

        test(`closes settings first when they went to a strip and back over ${view} on ${name}`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          await choose(page, view);
          const settings = await openSettings(page);

          await readAs(page, settings, "Long strip");
          await readAs(page, settings, "Left to right");

          await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
        });

        test(`closes settings first when they bring ${view} back from a strip on ${name}`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          await choose(page, view);
          await readAs(page, await openSettings(page), "Long strip");
          expect(await pressBack(page)).toEqual([true]);
          const settings = await openSettings(page);

          await readAs(page, settings, "Left to right");

          await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
        });

        test(`closes settings first when Screenshot mode went on and off over ${view} on ${name}`, async ({
          page,
        }) => {
          await openTheBookOn(page, screen);
          await choose(page, view);
          const settings = await openSettings(page);

          for (const said of ["on", "off"]) {
            await page.keyboard.press(SCREENSHOT_MODE_KEYS);
            await expect(
              page.getByText(`Screenshot mode is ${said}`),
            ).toBeAttached();
          }

          await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
        });
      }

      for (const [name, leave] of [
        ["Escape", (page: Page) => page.keyboard.press("Escape")],
        ["Full page", (page: Page) => wayOut(page).click()],
      ] as const) {
        test(`leaves no extra step back once ${view} is left with ${name}`, async ({
          page,
        }) => {
          await openTheBookOn(page, PORTRAIT);
          await choose(page, view);

          await leave(page);

          await expect(wayOut(page)).toHaveCount(0);
          await expect(page).toHaveURL(READER);
          await expectBackLeavesTheBook(page);
        });
      }

      test(`leaves for the series on one tap of the way back in ${view}`, async ({
        page,
      }) => {
        await openTheBookOn(page, PORTRAIT);
        await choose(page, view);

        await pressControl(
          page.locator("main > header").getByRole("link", { name: /^Back/u }),
        );

        await expect(page).toHaveURL(SERIES_PAGE);
        expect(await pressBack(page)).toEqual([true]);
        await expect(page).toHaveURL("/");
      });

      test(`goes from the next book to the series after ${view} in this one`, async ({
        page,
      }) => {
        await openTheBookOn(page, PORTRAIT);
        await choose(page, view);

        await pressControl(page.getByRole("link", { name: /^Next chapter/u }));

        await expect(page).toHaveURL(NEXT_READER);
        await waitForTheBook(page);
        await expect(wayOut(page)).toHaveCount(goesOn ? 1 : 0);
        if (goesOn) {
          await expectBackLeavesTheView(page, NEXT_READER);
        }
        await expectBackLeavesTheBook(page);
      });

      test(`keeps the book still while a back swipe belongs to ${view}`, async ({
        page,
      }) => {
        await openTheBookOn(page, PORTRAIT);
        await choose(page, view);

        await backSwipes.send(started(), moved(HALFWAY));

        await expect(page.locator("[data-previous-screen]")).toHaveCount(0);
        await backSwipes.send({ kind: "cancelled" });
        await expect(wayOut(page)).toBeVisible();
      });
    }

    test("goes from one view to the other in one step back", async ({
      page,
    }) => {
      await openTheBookOn(page, PORTRAIT);
      await choose(page, "Guided panels");
      await choose(page, "Split spread");

      await expectBackLeavesTheView(page);
      await expectBackLeavesTheBook(page);
    });

    test("closes settings beside the page before a view left and chosen again under them", async ({
      page,
    }) => {
      await openTheBookOn(page, TABLET_SIDEWAYS);
      await choose(page, "Guided panels");
      const settings = await openSettings(page);
      await pickFromMore(page, "Full page");
      await pickFromMore(page, "Guided panels");

      await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
    });

    test("closes settings beside the page before a view chosen after them", async ({
      page,
    }) => {
      await openTheBookOn(page, TABLET_SIDEWAYS);
      const settings = await openSettings(page);
      await pickFromMore(page, "Guided panels");

      await expectBackClosesSettingsThenTheViewThenTheBook(page, settings);
    });

    test("leaves the book once its layout has no such view any more", async ({
      page,
    }) => {
      await openTheBookOn(page, PORTRAIT);
      await choose(page, "Guided panels");
      const settings = await openSettings(page);
      await readAs(page, settings, "Long strip");

      expect(await pressBack(page)).toEqual([true]);

      await expect(settings).toHaveCount(0);
      await expect(page).toHaveURL(READER);
      await expectBackLeavesTheBook(page);
    });
  },
);
