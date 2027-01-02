import type { Locator, Page } from "@playwright/test";

import type { Platform } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure } from "./fake-backend.ts";
import {
  expect,
  EXPANDED_MIN_WIDTH,
  MEDIUM_MIN_WIDTH,
  selectByLongPress,
  test,
  viewportOf,
} from "./fixtures.ts";
import { followInApp } from "./follow-in-app.ts";
import { ipadRows, pickIpadRow } from "./ipad-series-rows.ts";
import { chapters, SectionShelf, volumes } from "./series-sections-shelf.ts";
import { SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const DESTINATIONS = [
  { name: "Library", path: "/", wideHeading: "Library" },
  { name: "Browse", path: "/browse", wideHeading: "Browse" },
  { name: "History", path: "/history", wideHeading: "History" },
  { name: "Settings", path: /\/settings/, wideHeading: "General" },
] as const;

const TABLETS = [
  { shape: "an upright", viewport: { width: 768, height: 1024 } },
  { shape: "a sideways", viewport: { width: 1180, height: 820 } },
] as const;

let marking = Promise.withResolvers<undefined>();

test.beforeEach(() => {
  marking = Promise.withResolvers<undefined>();
});

async function failOnceReleased(): Promise<never> {
  await marking.promise;
  throw new CommandFailure({
    code: "internal",
    message: "something went wrong inside the app",
  });
}

test.use({
  backend: {
    ...new SectionShelf([...volumes(1, 2, 3), ...chapters(99)]).backend(),
    markBooksUndoable: failOnceReleased,
  },
});

function isPhone(page: Page, platform: Platform | undefined): boolean {
  return platform !== undefined && viewportOf(page).width < MEDIUM_MIN_WIDTH;
}

function heading(page: Page, name: string): Locator {
  return page.getByRole("heading", { level: 1, name, exact: true });
}

function covers(page: Page): Locator {
  return page.getByRole("list", { name: "Volumes" });
}

function isIpad(page: Page, platform: Platform | undefined): boolean {
  return platform === "ios" && !isPhone(page, platform);
}

async function openSeries(page: Page): Promise<void> {
  await page.goto("/");
  await expect(heading(page, "Library")).toBeVisible();
  await followInApp(page, `/series/${SERIES_ID}`);
  await expect(heading(page, SERIES_TITLE)).toBeVisible();
}

async function expectFailureSaidElsewhere(page: Page): Promise<void> {
  await page
    .getByRole("group", { name: "Selected books" })
    .getByRole("button", { name: "Mark read", exact: true })
    .click();

  await followInApp(page, "/browse");
  await expect(heading(page, "Browse")).toBeVisible();
  marking.resolve(undefined);

  await expect(
    page
      .getByRole("region", { name: /^Notifications/u })
      .getByText("Couldn’t mark those books. Try again.", { exact: true }),
  ).toBeVisible();
}

async function pickAVolume(
  page: Page,
  platform: Platform | undefined,
): Promise<void> {
  await openSeries(page);
  if (isIpad(page, platform)) {
    await pickIpadRow(page, "Volume 1");
    await expect(
      ipadRows(page).getByRole("checkbox", { name: "Select Volume 1" }),
    ).toBeChecked();
    return;
  }
  await covers(page).scrollIntoViewIfNeeded();
  await selectByLongPress(page, covers(page).getByRole("listitem").first());
  await expect(
    covers(page).getByRole("checkbox", { name: "Volume 1", exact: true }),
  ).toBeChecked();
}

function leavesFromEverywhere(): void {
  test.beforeEach(({ page, platform }) => {
    test.skip(
      platform === undefined && viewportOf(page).width < EXPANDED_MIN_WIDTH,
      "narrower windows list books in rows",
    );
  });

  for (const { name, path, wideHeading } of DESTINATIONS) {
    test(`opens ${name} from the main navigation`, async ({
      page,
      platform,
    }) => {
      test.skip(
        isPhone(page, platform),
        "a phone puts the bar away while picking",
      );
      await pickAVolume(page, platform);

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name, exact: true })
        .click();

      const isWide = viewportOf(page).width >= EXPANDED_MIN_WIDTH;
      await expect(heading(page, isWide ? wideHeading : name)).toBeVisible();
      await expect(page).toHaveURL(path);
    });
  }

  test("opens another page a phone is sent to while its bar is away", async ({
    page,
    platform,
  }) => {
    test.skip(!isPhone(page, platform), "a phone puts the bar away");
    await pickAVolume(page, platform);

    await followInApp(page, "/history");

    await expect(heading(page, "History")).toBeVisible();
    await expect(page).toHaveURL("/history");
  });

  test("stops picking on Back, and goes to the library on the next one", async ({
    page,
    platform,
  }) => {
    await pickAVolume(page, platform);

    await page.goBack();
    await expect(page.getByRole("main").getByRole("checkbox")).toHaveCount(0);
    await expect(heading(page, SERIES_TITLE)).toBeVisible();
    await page.goBack();

    await expect(heading(page, "Library")).toBeVisible();
    await expect(page).toHaveURL("/");
  });

  test("says in a notice that Mark read failed after another page was opened", async ({
    page,
    platform,
  }) => {
    await pickAVolume(page, platform);
    await expectFailureSaidElsewhere(page);
  });

  test("goes to the library from the link back to it once picking is over", async ({
    page,
    platform,
  }) => {
    test.skip(!isIpad(page, platform), "a link an iPad draws");
    await pickAVolume(page, platform);

    await page.getByRole("button", { name: "Clear the selection" }).click();
    await page.getByRole("link", { name: "Back to the library" }).click();

    await expect(heading(page, "Library")).toBeVisible();
    await expect(page).toHaveURL("/");
  });
}

test.describe(
  "a series left with a volume picked",
  { tag: "@native" },
  leavesFromEverywhere,
);

for (const { shape, viewport } of TABLETS) {
  test.describe(
    `a series left with a volume picked on ${shape} tablet`,
    { tag: "@native" },
    () => {
      test.use({ viewport });
      test.beforeEach(({ platform }) => {
        test.skip(platform === undefined, "tablets with a look of their own");
      });

      leavesFromEverywhere();
    },
  );
}

test.describe("a list of chapters left on an iPad", { tag: "@native" }, () => {
  test.use({
    viewport: TABLETS[0].viewport,
    backend: {
      ...new SectionShelf(chapters(1, 2, 3)).backend(),
      markBooksUndoable: failOnceReleased,
    },
  });

  test("says in a notice that Mark read failed after another page was opened", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "iPads only");
    await openSeries(page);
    await pickIpadRow(page, "Chapter 1");

    await expectFailureSaidElsewhere(page);
  });
});
