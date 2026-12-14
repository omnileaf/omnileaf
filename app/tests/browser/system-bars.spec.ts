import type { Theme, ThemePreference } from "../../src/lib/ipc/bindings.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";
import { BOOK_ID, NOT_STARTED, readerBook, servePages } from "./reader-book.ts";

const reports: {
  readonly theme: Theme;
  readonly preference: ThemePreference;
  readonly statusTheme: Theme;
}[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    openBook: (id) => ({ ...readerBook(NOT_STARTED), id }),
    matchSystemBars: (theme, preference, statusTheme) => {
      reports.push({ theme, preference, statusTheme: statusTheme ?? theme });
      return null;
    },
  },
});

test.beforeEach(() => {
  reports.length = 0;
});

function lastReportedTheme(): Theme | undefined {
  return reports.at(-1)?.theme;
}

function lastReportedStatusTheme(): Theme | undefined {
  return reports.at(-1)?.statusTheme;
}

function lastReportedPreference(): ThemePreference | undefined {
  return reports.at(-1)?.preference;
}

test("reports the device's theme when the app opens", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });

  await page.goto("/");

  await expect.poll(lastReportedTheme).toBe("dark");
});

test("reports the device's new theme when it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect.poll(lastReportedTheme).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });

  await expect.poll(lastReportedTheme).toBe("dark");
});

test("reports the theme chosen in Settings > Appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings/appearance");
  await expect.poll(lastReportedTheme).toBe("dark");

  await page.getByRole("radio", { name: "Light" }).click();

  await expect.poll(lastReportedTheme).toBe("light");
});

test("reports that the theme follows the device until one is chosen", async ({
  page,
}) => {
  await page.goto("/settings/appearance");
  await expect.poll(lastReportedPreference).toBe("system");

  await page.getByRole("radio", { name: "Dark" }).click();

  await expect.poll(lastReportedPreference).toBe("dark");
});

test("asks for light bar icons over the dark reader while a book is open, whatever the theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await servePages(page);
  await page.goto("/");
  await expect.poll(lastReportedTheme).toBe("light");

  await page.goto(`/read/${BOOK_ID}`);
  await expect.poll(lastReportedTheme).toBe("dark");
  await page.keyboard.press("Escape");

  await expect.poll(lastReportedTheme).toBe("light");
  expect(lastReportedPreference()).toBe("system");
});

test("draws the bars dark over a book that couldn't be opened, as the reader's own screen", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });

  await page.goto("/read/not-a-book");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await expect.poll(lastReportedTheme).toBe("dark");
});

test.describe("Android reader status bar", { tag: "@native" }, () => {
  test.beforeEach(async ({ page, platform }) => {
    test.skip(platform !== "android", "Android's status bar has its own style");
    await page.addInitScript(() => {
      localStorage.setItem("omnileaf.readerGuide.leftToRight", "seen");
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.setProperty(
          "--system-inset-top",
          "24px",
        );
      });
    });
    await servePages(page);
  });

  for (const solid of [false, true]) {
    test(`updates the status icons with ${solid ? "solid" : "see-through"} controls in Reading settings`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: "light" });
      if (solid) {
        await page.addInitScript(() => {
          localStorage.setItem("omnileaf.solidReaderBars", "on");
        });
      }
      await page.goto(`/read/${BOOK_ID}`);
      await expect.poll(lastReportedStatusTheme).toBe("dark");
      await page
        .getByRole("button", { name: "Reading settings", exact: true })
        .click();

      const controls = page.getByRole("radiogroup", {
        name: "Controls",
        exact: true,
      });
      await controls
        .getByRole("radio", { name: "Match the app", exact: true })
        .click();

      await expect.poll(lastReportedStatusTheme).toBe("light");
      expect(lastReportedTheme()).toBe("dark");

      await controls.getByRole("radio", { name: "Dark", exact: true }).click();

      await expect.poll(lastReportedStatusTheme).toBe("dark");
    });
  }

  test("uses the tap guide's status backdrop until the guide is dismissed", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto("/settings/reading");
    await page.getByRole("button", { name: "Replay the tap guide" }).click();
    await page.goto(`/read/${BOOK_ID}`);

    const guide = page.getByRole("note", { name: /to turn pages$/u });
    await expect(guide).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    await guide.getByRole("button", { name: "Got it" }).click();

    await expect(guide).toBeHidden();
    await expect.poll(lastReportedStatusTheme).toBe("light");
  });

  test("keeps one status backdrop across a tablet while keyboard shortcuts are open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({ background: "white" }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect.poll(lastReportedStatusTheme).toBe("light");

    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(sheet).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    const protection = page.locator("[data-reader-status-protection]");
    await expect(protection).toHaveCSS("width", "1024px");
    await expect(protection).toHaveCSS("height", "24px");
    await expect(protection).toHaveCSS("opacity", "1");
    await expect(protection).toHaveCSS(
      "background-color",
      await sheet.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    );
    await expect(sheet).toHaveCSS("inset-block-start", "24px");

    await sheet
      .getByRole("button", { name: "Close keyboard shortcuts" })
      .click();

    await expect(sheet).toBeHidden();
    await expect.poll(lastReportedStatusTheme).toBe("light");
  });

  test("follows the page backdrop when controls hide and restores the shell on exit", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => {
      localStorage.setItem(
        "omnileaf.readerSettings.all",
        JSON.stringify({
          background: "white",
        }),
      );
    });
    await page.goto(`/read/${BOOK_ID}`);
    await expect(
      page.getByRole("img", { name: "Page 1", exact: true }),
    ).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("dark");

    const protection = page.locator("[data-reader-status-protection]");
    await expect(protection).toHaveCount(0);
    await page
      .locator("[data-tap-zones]")
      .getByRole("button", { name: "Next page", exact: true })
      .click();

    await expect(
      page.getByRole("img", { name: "Page 2", exact: true }),
    ).toBeVisible();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await expect(protection).toHaveCSS("height", "24px");
    await expect(protection).toHaveCSS("opacity", "0.75");

    const ground = await page.locator("main").evaluate((element) => {
      return getComputedStyle(element).backgroundColor;
    });
    await expect(protection).toHaveCSS("background-color", ground);
    const reportCount = reports.length;
    await page
      .locator("[data-tap-zones]")
      .getByRole("button", { name: "Next page", exact: true })
      .click();
    await expect(
      page.getByRole("img", { name: "Page 3", exact: true }),
    ).toBeVisible();
    expect(reports).toHaveLength(reportCount);

    await page
      .getByRole("button", { name: "Show the controls", exact: true })
      .click();

    await expect.poll(lastReportedStatusTheme).toBe("dark");
    await expect(protection).toHaveCount(0);

    await page
      .getByRole("button", { name: "Hide the controls", exact: true })
      .click();
    await expect.poll(lastReportedStatusTheme).toBe("light");
    await page.keyboard.press("Escape");

    await expect(page).not.toHaveURL(/\/read\//u);
    await expect.poll(lastReportedStatusTheme).toBe("dark");
    expect(lastReportedPreference()).toBe("system");
  });
});
