import type { Locator, Page } from "@playwright/test";

import type { MissingFolder } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  MEDIUM_MIN_WIDTH,
  setTextScale,
  sidewaysOverflow,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { pagedSeries, sampleSeries } from "./series-catalog.ts";

const LIBRARY = sampleSeries(12);
const FOLDER_ID = "5a4d1e00-0000-4000-8002-000000000002";
const COMICS = {
  folder: {
    id: FOLDER_ID,
    kind: "linked",
    name: "Comics",
    location: "/media/Comics",
    isAvailable: false,
  },
  problem: { kind: "missing" },
  hiddenSeries: 41,
  isShownAnyway: false,
} as MissingFolder;

let missing: MissingFolder[] = [];
let asked: string[] = [];

const BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  librarySeries: pagedSeries(() => LIBRARY),
  librarySeriesCount: () => LIBRARY.length,
  missingLibraryFolders: () => missing,
  libraryHiddenSeriesCount: () => (missing.length > 0 ? 41 : 0),
  relocateLibraryFolder: (id) => {
    asked.push(`relocate ${id}`);
    missing = [];
    return null;
  },
};

function sidebarItem(page: Page): Locator {
  return page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: /^Needs attention/ });
}

function popover(page: Page): Locator {
  return page.getByRole("dialog", { name: "Needs attention" });
}

async function openLibraryOnADesktop(page: Page): Promise<void> {
  test.skip(
    viewportOf(page).width < EXPANDED_MIN_WIDTH ||
      test.info().project.use.isMobile === true,
    "the desktop's sidebar",
  );
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
}

test.use({ backend: BACKEND });

test.beforeEach(() => {
  missing = [COMICS];
  asked = [];
});

test.describe("on a desktop", () => {
  test("counts what needs attention in the sidebar, just above Settings", async ({
    page,
  }) => {
    await openLibraryOnADesktop(page);

    await expect(sidebarItem(page)).toHaveAccessibleName(
      "Needs attention: 1 thing",
    );
    await expect(
      sidebarItem(page).getByText("1", { exact: true }),
    ).toBeVisible();
    const item = await sidebarItem(page).boundingBox();
    const settings = await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .boundingBox();
    expect(settings?.y).toBeGreaterThan(item?.y ?? Number.POSITIVE_INFINITY);
  });

  test("lists each problem with the button that fixes it in a popover", async ({
    page,
  }) => {
    await openLibraryOnADesktop(page);

    await sidebarItem(page).click();

    const row = popover(page).getByRole("listitem");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Comics isn’t there");
    await expect(row).toContainText("41 series hidden until it’s back");
    await expect(
      row.getByRole("button", { name: "Find it" }),
    ).toHaveAccessibleDescription("Comics isn’t there");
  });

  test("fixes a problem from its row, and the count goes once nothing needs attention", async ({
    page,
  }) => {
    await openLibraryOnADesktop(page);
    await sidebarItem(page).click();

    await popover(page).getByRole("button", { name: "Find it" }).click();

    await expect(sidebarItem(page)).toHaveCount(0);
    expect(asked).toEqual([`relocate ${FOLDER_ID}`]);
  });

  test("keeps a dismissed problem in the list until it's fixed", async ({
    page,
  }) => {
    await openLibraryOnADesktop(page);
    await page
      .getByRole("listitem")
      .filter({ hasText: "Comics isn’t there" })
      .getByRole("button", { name: "Dismiss" })
      .click();

    await sidebarItem(page).click();

    await expect(popover(page)).toContainText("Comics isn’t there");
  });

  test("shows no item when nothing needs attention", async ({ page }) => {
    missing = [];
    await openLibraryOnADesktop(page);

    await expect(sidebarItem(page)).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations with the popover open in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openLibraryOnADesktop(page);
      await sidebarItem(page).click();
      await expect(popover(page)).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

function dot(page: Page): Locator {
  return page.getByRole("button", { name: /^Needs attention/ });
}

function sheet(page: Page): Locator {
  return page.getByRole("dialog", { name: "Needs attention" });
}

async function openLibraryOnAPhone(page: Page): Promise<void> {
  test.skip(
    test.info().project.use.isMobile !== true,
    "the phone's dot on the library's title",
  );
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Series" })).toBeVisible();
}

test.describe("on a phone", () => {
  test.use({
    backend: { ...BACKEND, appInfo: () => fakeAppInfo("android") },
  });

  test("puts a dot on the library's title that says how many things need attention", async ({
    page,
  }) => {
    await openLibraryOnAPhone(page);

    await expect(dot(page)).toHaveAccessibleName("Needs attention: 1 thing");
    const title = await page
      .getByRole("heading", { name: "Library" })
      .boundingBox();
    const button = await dot(page).boundingBox();
    expect(button?.x).toBeGreaterThan(title?.x ?? Number.POSITIVE_INFINITY);
  });

  test("opens a sheet listing each problem with the button that fixes it", async ({
    page,
  }) => {
    await openLibraryOnAPhone(page);

    await dot(page).click();

    const row = sheet(page).getByRole("listitem");
    await expect(row).toContainText("Comics isn’t there");
    await expect(row).toContainText("41 series hidden until it’s back");
    await expect(row.getByRole("button", { name: "Find it" })).toBeVisible();
  });

  test("fixes a problem from the sheet, and the dot goes once nothing needs attention", async ({
    page,
  }) => {
    await openLibraryOnAPhone(page);
    await dot(page).click();

    await sheet(page).getByRole("button", { name: "Find it" }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(dot(page)).toHaveCount(0);
    expect(asked).toEqual([`relocate ${FOLDER_ID}`]);
  });

  test.describe("with a folder on a network share it can't reach", () => {
    const ON_A_SHARE = {
      ...COMICS,
      problem: {
        kind: "shareUnreachable",
        share: { server: "nas", name: "nas/comics" },
      },
    } as MissingFolder;

    test.beforeEach(() => {
      missing = [ON_A_SHARE];
    });

    test("asks to choose the share again before Android's picker, as the library does", async ({
      page,
    }) => {
      await openLibraryOnAPhone(page);
      await dot(page).click();

      await sheet(page)
        .getByRole("button", { name: "Choose it again" })
        .click();

      await expect(
        page.getByRole("dialog", { name: "Choose Comics again" }),
      ).toBeVisible();
      expect(asked).toEqual([]);
    });

    test("numbers each step in label medium on the soft accent, in its ink", async ({
      page,
    }) => {
      test.skip(
        viewportOf(page).width >= MEDIUM_MIN_WIDTH,
        "an Android phone's sheet",
      );
      await openLibraryOnAPhone(page);
      await dot(page).click();
      await sheet(page)
        .getByRole("button", { name: "Choose it again" })
        .click();
      const number = page
        .getByRole("dialog", { name: "Choose Comics again" })
        .getByRole("listitem")
        .first()
        .getByText("1", { exact: true });

      await expect(number).toHaveCSS("font-size", "12px");
      await expect(number).toHaveCSS("line-height", "16px");
      await expect(number).toHaveCSS("font-weight", "500");
      await expect(number).toHaveCSS("letter-spacing", "0.5px");
      await expect(number).toHaveCSS(
        "color",
        await tokenColour(page, "--native-color-on-button-secondary"),
      );
    });

    test("finds the folder once choosing it again goes on", async ({
      page,
    }) => {
      await openLibraryOnAPhone(page);
      await dot(page).click();
      await sheet(page)
        .getByRole("button", { name: "Choose it again" })
        .click();

      await page
        .getByRole("dialog", { name: "Choose Comics again" })
        .getByRole("button", { name: "Continue" })
        .click();

      await expect.poll(() => asked).toEqual([`relocate ${FOLDER_ID}`]);
    });
  });

  test("closes the sheet with Escape and goes back to the dot", async ({
    page,
  }) => {
    await openLibraryOnAPhone(page);
    await dot(page).click();
    await expect(sheet(page)).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(sheet(page)).toHaveCount(0);
    await expect(dot(page)).toBeFocused();
  });

  test("leaves a row's words room beside a long fix at the largest text", async ({
    page,
  }) => {
    missing = [{ ...COMICS, problem: { kind: "lostAccess" } }];
    await setTextScale(page, LARGEST_TEXT_SCALE);
    await openLibraryOnAPhone(page);
    await dot(page).click();

    const row = sheet(page).getByRole("listitem");
    const rowBox = await row.boundingBox();
    const fixBox = await row
      .getByRole("button", { name: "Choose it again" })
      .boundingBox();
    expect(fixBox?.width).toBeLessThanOrEqual((rowBox?.width ?? 0) / 2);
    expect(await sidewaysOverflow(page, "body")).toEqual([]);
  });

  test("shows no dot when nothing needs attention", async ({ page }) => {
    missing = [];
    await openLibraryOnAPhone(page);

    await expect(dot(page)).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations with the sheet open in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await openLibraryOnAPhone(page);
      await dot(page).click();
      await expect(sheet(page)).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("in the Settings list on a phone", () => {
  test.use({
    backend: { ...BACKEND, appInfo: () => fakeAppInfo("android") },
  });

  test.beforeEach(() => {
    test.skip(
      test.info().project.use.isMobile !== true,
      "the Settings list of a phone or tablet",
    );
  });

  function card(page: Page): Locator {
    return page.getByRole("button", { name: "Needs attention 1 thing to fix" });
  }

  test("sits on top, above the App group, with how many things to fix", async ({
    page,
  }) => {
    await page.goto("/settings");

    await expect(card(page)).toBeVisible();
    const top = await card(page).boundingBox();
    const app = await page.getByRole("heading", { name: "App" }).boundingBox();
    expect(app?.y).toBeGreaterThan(top?.y ?? Number.POSITIVE_INFINITY);
  });

  test("opens the sheet of what needs attention", async ({ page }) => {
    await page.goto("/settings");

    await card(page).click();

    await expect(sheet(page)).toContainText("Comics isn’t there");
  });

  test("goes once nothing needs attention", async ({ page }) => {
    missing = [];
    await page.goto("/settings");

    await expect(page.getByRole("heading", { name: "App" })).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${theme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("/settings");
      await expect(card(page)).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
});

test.describe("on a desktop almost out of space", () => {
  test.use({
    backend: {
      ...BACKEND,
      checkStorage: () => ({
        omnileafBytes: 1_440_000_000,
        cachedPagesBytes: 1_200_000_000,
        coversBytes: 210_000_000,
        freeBytes: 1_100_000_000,
        totalBytes: 128_000_000_000,
        isLow: true,
      }),
    },
  });

  test("lists running low after the missing folder, and leads to Storage to free some up", async ({
    page,
  }) => {
    await openLibraryOnADesktop(page);
    await expect(sidebarItem(page)).toHaveAccessibleName(
      "Needs attention: 2 things",
    );
    await sidebarItem(page).click();
    const rows = popover(page).getByRole("listitem");
    await expect(rows.nth(1)).toContainText(
      /Almost out of space\s*1\.1 GB left\s/,
    );

    await rows.nth(1).getByRole("button", { name: "Free up space" }).click();

    await expect(
      page.getByRole("heading", { name: "Storage", level: 1 }),
    ).toBeVisible();
  });
});
