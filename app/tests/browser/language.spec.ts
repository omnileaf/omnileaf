import type { Page } from "@playwright/test";

import type {
  BackupNoticeWords,
  Platform,
} from "../../src/lib/ipc/bindings.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

const POINTER_ROW_HEIGHT = 60;

function languageRow(page: Page) {
  return page.getByRole("main").getByRole("link", { name: /^Language/ });
}

async function openGeneral(page: Page): Promise<void> {
  await page.goto("/settings/general");
  await expect(
    page.getByRole("heading", { level: 1, name: "General" }),
  ).toBeVisible();
}

test("follows the system language by default", async ({ page }) => {
  await openGeneral(page);

  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test.describe("on Windows", () => {
  testOnlyInItsWebview("windows");
  test.use(onPlatform("windows"));

  test("shows the current language in its own name on General", async ({
    page,
  }) => {
    await openGeneral(page);

    const current = languageRow(page).locator("[lang]");

    await expect(current).toHaveText("English");
    await expect(current).toHaveAttribute("lang", "en");
  });

  test("picks a language and comes back to General", async ({ page }) => {
    await openGeneral(page);
    const english = page.getByRole("radio", { name: "English", exact: true });

    await languageRow(page).click();
    await expect(page).toHaveURL("/settings/general/language");
    await expect(
      page.getByRole("heading", { level: 1, name: "Language" }),
    ).toBeFocused();
    await english.click();
    await expect(english).toBeChecked();
    await page
      .getByRole("link", { name: "Back to General", exact: true })
      .filter({ visible: true })
      .click();

    await expect(page).toHaveURL("/settings/general");
    await expect(languageRow(page)).toContainText("English");
  });

  test("points the Language row's chevron toward the end of the line in a right-to-left language", async ({
    page,
  }) => {
    await openGeneral(page);
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });

    await expect(languageRow(page).locator("svg, [data-icon]")).toHaveCSS(
      "scale",
      "-1 1",
    );
  });
});

test.describe("on Android", () => {
  testOnlyInItsWebview("android");
  test.use(onPlatform("android"));

  test("offers the system language in a choice dialog from a two-line row", async ({
    page,
  }) => {
    await page.goto("/settings/general");

    const row = page.getByRole("button", { name: /^Language/ });

    expect((await boxOf(row)).height).toBeGreaterThanOrEqual(72);
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Language" });
    await expect(
      dialog.getByRole("radio", { name: /Use the system language/ }),
    ).toBeChecked();
  });
});

test.describe("the words of backup notifications", () => {
  const handed: string[] = [];
  const hearing = (platform: Platform) => ({
    backend: {
      ...onPlatform(platform).backend,
      rememberBackupNoticeWords: (words: BackupNoticeWords) => {
        handed.push(words.restored);
        return null;
      },
    },
  });

  test.beforeEach(async ({ page }) => {
    handed.length = 0;
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem("seeded") === null) {
        window.sessionStorage.setItem("seeded", "yes");
        window.localStorage.setItem("omnileaf.language", "en-XA");
      }
    });
  });

  test.describe("on Android", () => {
    testOnlyInItsWebview("android");
    test.use(hearing("android"));

    test("are handed over in the app's language, and again once another is chosen", async ({
      page,
    }) => {
      await page.goto("/settings/general");
      await expect.poll(() => handed).toHaveLength(1);

      await page.getByRole("button", { name: /^⟦Ļáñĝûáĝé/u }).click();
      await page
        .getByRole("dialog")
        .getByRole("radio", { name: "English", exact: true })
        .click();

      await expect.poll(() => handed.at(-1)).toBe("Library restored");
      expect(handed).toHaveLength(2);
      expect(handed[0]).not.toBe("Library restored");
    });
  });

  test.describe("on a desktop", () => {
    test.use(hearing("linux"));

    test("are not handed over", async ({ page }) => {
      await page.goto("/settings/general");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      expect(handed).toEqual([]);
    });
  });
});

test.describe("on a desktop", () => {
  test.use({
    ...onPlatform("linux"),
    viewport: { width: 1280, height: 800 },
  });

  test("shows the Language row 60px tall", async ({ page }) => {
    await page.goto("/settings/general");

    const row = await boxOf(
      page
        .locator("[data-setting-row]")
        .filter({ has: page.getByRole("combobox", { name: "Language" }) }),
    );

    expect(row.height).toBe(POINTER_ROW_HEIGHT);
  });

  test("marks each language's own name with that language", async ({
    page,
  }) => {
    await page.goto("/settings/general");
    const options = page
      .getByRole("combobox", { name: "Language" })
      .locator("option");

    await expect(options.filter({ hasText: /^English$/ })).toHaveAttribute(
      "lang",
      "en",
    );
    await expect(
      options.filter({ hasText: "Use the system language" }),
    ).not.toHaveAttribute("lang");
  });
});

for (const platform of ["android", "ios", "linux"] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`on ${platform}`, () => {
      testOnlyInItsWebview(platform);
      test.use(onPlatform(platform));

      test(`Settings > General has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/settings/general");
        await expect(
          page.getByRole("heading", { level: 1, name: "General" }),
        ).toBeVisible();

        const violations = await accessibilityViolations(page);

        expect(violations).toEqual([]);
      });
    });
  }
}

test.describe("sorting the library", () => {
  const told: string[] = [];

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      setAppLanguage: (language) => {
        told.push(language);
        return null;
      },
    },
  });

  test.beforeEach(() => {
    told.length = 0;
  });

  test("tells the library the language the app shows", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(told).toEqual(["en"]);
  });

  test("tells the library again when another language is chosen", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem("seeded") === null) {
        window.sessionStorage.setItem("seeded", "yes");
        window.localStorage.setItem("omnileaf.language", "en-XA");
      }
    });
    await page.goto("/settings/general/language");
    await expect.poll(() => told).toEqual(["en-XA"]);

    await page.getByRole("radio", { name: "English", exact: true }).click();

    await expect.poll(() => told).toEqual(["en-XA", "en"]);
  });

  test("tells the library the language chosen in Settings", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("omnileaf.language", "en-XA");
    });

    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(told).toEqual(["en-XA"]);
  });
});
