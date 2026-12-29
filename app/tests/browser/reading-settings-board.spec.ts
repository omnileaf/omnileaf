import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  EXPANDED_MIN_WIDTH,
  settle,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const PANEL_WIDTH = 368;
const CONTROL_WIDTH = { wide: 208, narrow: 228 } as const;
const ROW_GRID_CONTROLS = [
  ["group", "Page layout"],
  ["combobox", "Fit page to"],
  ["group", "Background"],
  ["group", "Controls"],
] as const;

test.use({ backend: readerBackend(DEFAULT_BACKEND) });

function isWide(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

async function openBook(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

type PanelRole = "complementary" | "dialog";

function settingsPanel(
  page: Page,
  role: PanelRole = isWide(page) ? "complementary" : "dialog",
): Locator {
  return page.getByRole(role, { name: "Reading settings" });
}

async function openSettings(page: Page, role?: PanelRole): Promise<Locator> {
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  const panel = settingsPanel(page, role);
  await expect(panel).toBeVisible();
  await settle(panel);
  return panel;
}

async function choose(panel: Locator, group: string, choice: string) {
  await panel
    .getByRole("group", { name: group })
    .getByRole("radio", { name: choice, exact: true })
    .click();
}

test("opens Reading settings beside the page on desktops and in a drawer on phones", async ({
  page,
}) => {
  await openBook(page);

  const panel = await openSettings(page);

  if (isWide(page)) {
    expect(Math.round((await boxOf(panel)).width)).toBe(PANEL_WIDTH);
    const shown = await boxOf(page.getByRole("img", { name: "Page 1" }));
    expect(shown.x + shown.width).toBeLessThan(
      viewportOf(page).width - PANEL_WIDTH,
    );
  }
  await expect(
    panel.getByRole("group", { name: "Apply to" }).getByRole("radio"),
  ).toHaveText(["This series", "All series"]);
});

function centreOf(box: { y: number; height: number }): number {
  return box.y + box.height / 2;
}

test("lays the settings on one row grid, a hairline between rows and every control on one right edge", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  await settle(page.locator("body"));
  const mode = await boxOf(
    panel.getByRole("combobox", { name: "Reading mode" }),
  );
  const modeLabel = await boxOf(
    panel.getByText("Reading mode", { exact: true }),
  );

  expect(centreOf(modeLabel)).toBeCloseTo(centreOf(mode), 0);
  expect(Math.round(mode.width)).toBe(
    isWide(page) ? CONTROL_WIDTH.wide : CONTROL_WIDTH.narrow,
  );
  await expect(panel.locator('[data-slot="setting-row"]').nth(1)).toHaveCSS(
    "border-bottom-width",
    "1px",
  );
  if (!isWide(page)) {
    return;
  }
  const rightEdge = Math.round(mode.x + mode.width);
  for (const [role, name] of ROW_GRID_CONTROLS) {
    const control = await boxOf(panel.getByRole(role, { name, exact: true }));
    expect(Math.round(control.x + control.width), name).toBe(rightEdge);
    expect(Math.round(control.width), name).toBe(CONTROL_WIDTH.wide);
  }
  const brightness = await boxOf(
    panel.getByRole("slider", { name: "Brightness" }).locator(".."),
  );
  expect(Math.round(brightness.x + brightness.width)).toBe(rightEdge);
});

test("puts each label of Pages and Light beside its control, on phones as on desktops", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  await settle(page.locator("body"));
  const mode = await boxOf(
    panel.getByRole("combobox", { name: "Reading mode" }),
  );
  const rightEdge = Math.round(mode.x + mode.width);

  for (const [role, name] of [
    ["combobox", "Tap zones"],
    ["combobox", "Page turn"],
  ] as const) {
    const field = panel.getByRole(role, { name });
    await field.scrollIntoViewIfNeeded();
    const control = await boxOf(field);
    const label = await boxOf(panel.getByText(name, { exact: true }));
    expect(centreOf(label), name).toBeCloseTo(centreOf(control), 0);
    expect(Math.round(control.x + control.width), name).toBe(rightEdge);
  }
  for (const name of ["Brightness", "Warmth"]) {
    const slider = panel.getByRole("slider", { name });
    await slider.scrollIntoViewIfNeeded();
    const control = await boxOf(slider.locator(".."));
    const label = await boxOf(panel.getByText(name, { exact: true }));
    expect(centreOf(label), name).toBeCloseTo(centreOf(control), 0);
    expect(Math.round(control.x + control.width), name).toBe(rightEdge);
  }
});

test.describe("before the first book opens", () => {
  test.use({ hasSeenReaderGuide: false });

  for (const [profile, expectedSpeed] of [
    ["fresh", "Normal · 350 ms"],
    ["upgrading", "Instant"],
  ] as const) {
    test(`keeps the ${profile} reader's page turn when disabling the tap guide before opening a book`, async ({
      page,
    }) => {
      if (profile === "upgrading") {
        await page.addInitScript(() => {
          const key = "omnileaf.readerHints.tapGuide";
          if (localStorage.getItem(key) === null) {
            localStorage.setItem(key, "on");
          }
        });
      }
      await page.goto("/settings/reading");
      const guide = page.getByRole("switch", { name: "Tap guide" });
      await guide.click();
      await expect(guide).toHaveAttribute("aria-checked", "false");
      await openBook(page);

      const settings = await openSettings(page);
      await expect(
        settings.getByRole("combobox", { name: "Page turn" }),
      ).toHaveText(expectedSpeed);
    });
  }
});

for (const layout of ["phone", "tablet"]) {
  test(
    `gives the Page turn trigger and every option a native touch target on a ${layout}`,
    { tag: "@native" },
    async ({ page, platform }) => {
      test.skip(
        platform !== "ios" && platform !== "android",
        "native mobile touch targets",
      );
      const android = platform === "android";
      if (layout === "tablet") {
        await page.setViewportSize({ width: 820, height: 1180 });
      }
      await openBook(page);
      const settings = await openSettings(
        page,
        android && layout === "tablet" ? "complementary" : undefined,
      );
      await showReadingSettingsTab(page, "Controls");
      const trigger = settings.getByRole("combobox", { name: "Page turn" });
      const target = android ? 48 : 44;

      await expect(trigger).toBeVisible();
      expect((await boxOf(trigger)).height).toBeGreaterThanOrEqual(target);
      await trigger.click();

      const menu = page.getByRole("listbox", { name: "Page turn" });
      const items = menu.getByRole("option");
      await expect(items).toHaveCount(4);
      await settle(menu);
      for (const option of await items.all()) {
        expect((await boxOf(option)).height).toBeGreaterThanOrEqual(target);
      }
    },
  );
}

test("names the layouts in full and says how to zoom, on phones", async ({
  page,
}) => {
  test.skip(isWide(page), "desktops name them One and Two beside the label");
  await openBook(page);

  const panel = await openSettings(page);

  const layout = panel.getByRole("group", { name: "Page layout" });
  await expect(layout.getByRole("radio", { name: "One page" })).toBeVisible();
  await expect(layout.getByRole("radio", { name: "Two pages" })).toBeVisible();
  await expect(
    panel.getByText("Pinch or double-tap a page to zoom."),
  ).toBeVisible();
});

test("paints the page's ground in the background chosen", async ({ page }) => {
  await openBook(page);
  const panel = await openSettings(page);

  await choose(panel, "Background", "White");

  await expect(page.getByRole("main")).toHaveCSS(
    "background-color",
    await tokenColour(page, "--reader-white"),
  );
});

test("draws the controls on the app's own colours when they match the app", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  await expect(page.getByRole("main")).toHaveAttribute("data-theme", "dark");

  await choose(panel, "Controls", "Match the app");

  await expect(page.getByRole("main")).not.toHaveAttribute("data-theme");
});

test("dims the page with Light, from the quick setting's popover", async ({
  page,
}) => {
  await openBook(page);
  const light = page
    .getByRole("group", { name: "Quick settings" })
    .getByRole("button", { name: "Light" });

  await pressControl(light);

  await expect(light).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("dialog", { name: "Light, for this reader only" }),
  ).toBeVisible();
  await expect(
    page.getByRole("slider", { name: "Brightness" }).first(),
  ).toHaveAttribute("aria-valuenow", "80");
});

test("keeps a series' own settings once they apply to this series", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  await choose(panel, "Apply to", "This series");
  await choose(panel, "Background", "Grey");

  await page.reload();
  const again = await openSettings(page);

  await expect(
    again
      .getByRole("group", { name: "Apply to" })
      .getByRole("radio", { name: "This series" }),
  ).toBeChecked();
  await expect(
    again
      .getByRole("group", { name: "Background" })
      .getByRole("radio", { name: "Grey" }),
  ).toBeChecked();
});

test("keeps the backgrounds' boxes still as the choice changes", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  const backgrounds = panel
    .getByRole("group", { name: "Background" })
    .getByRole("radio");
  const boxesOf = async () => Promise.all((await backgrounds.all()).map(boxOf));

  await backgrounds.first().scrollIntoViewIfNeeded();
  const backgroundsBefore = await boxesOf();
  for (const background of await backgrounds.all()) {
    await background.click();
    await expect(background).toBeChecked();
    expect(await boxesOf()).toEqual(backgroundsBefore);
  }
});

test("keeps the page layouts' boxes still as the choice changes", async ({
  page,
}) => {
  await openBook(page);
  const panel = await openSettings(page);
  const layouts = panel
    .getByRole("group", { name: "Page layout" })
    .getByRole("radio");
  const boxesOf = async () => Promise.all((await layouts.all()).map(boxOf));

  await layouts.first().scrollIntoViewIfNeeded();
  const layoutsBefore = await boxesOf();
  for (const layout of [layouts.nth(2), layouts.nth(1)]) {
    await layout.click();
    await expect(layout).toBeChecked();
    expect(await boxesOf()).toEqual(layoutsBefore);
  }
});

test("closes the panel with Escape before leaving the book", async ({
  page,
}) => {
  test.skip(!isWide(page), "phones close the drawer like any sheet");
  await openBook(page);
  await openSettings(page);

  await page.keyboard.press("Escape");

  await expect(settingsPanel(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
});

test("keeps the screen on while reading", async ({ page }) => {
  await page.addInitScript(() => {
    const asked: string[] = [];
    Object.defineProperty(window, "wakeLocksAsked", { value: asked });
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: (type: string) => {
          asked.push(type);
          return Promise.resolve({ release: () => Promise.resolve() });
        },
      },
    });
  });
  await openBook(page);

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { wakeLocksAsked: string[] }).wakeLocksAsked,
      ),
    )
    .toEqual(["screen"]);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`Reading settings have no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await openBook(page);
    await openSettings(page);

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}
