import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  expect,
  openFakeApp,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { LONG_FOLDER_NAME } from "./long-folders.ts";
import { sampleLibraryOn, SCREENS, visit } from "./screens.ts";
import { overlaps } from "./text-fit.ts";

const SIDE = 32;
const UNDER_TITLE = 24;
const CARD_INSET = 24;
const TRAIL_INSET = 16;
const ENTRY_INSET = 16;
const ROW = 60;
const CARD_PAD = 6;
const NAME = { size: "14px", weight: "500" };
const LARGE = 2;
const ALIGNED = 1;
const BUTTON_GAP = 8;
const FOLDER_SCREENS = [
  { name: "library settings", folder: "Sample Comics" },
  {
    name: "library settings with a folder that looks empty",
    folder: "Old comics",
  },
  { name: "library settings with two folders counting", folder: undefined },
  {
    name: "library settings with long folder names",
    folder: LONG_FOLDER_NAME,
  },
] as const;
const TAP_ZONES = [
  "Edges",
  "L shape",
  "Left hand",
  "Right hand",
  "Custom",
  "Off",
] as const;
const PAGES = [
  "general",
  "library",
  "library/tabs",
  "library/tags",
  "library/adult-content",
  "reading",
  "privacy",
  "privacy/screenshot-mode",
  "storage",
  "advanced",
  "about",
] as const;

testOnlyInItsWebview("linux");
test.use({
  platform: "linux",
  backend: sampleLibraryOn("linux"),
  viewport: { width: 1280, height: 800 },
});

function main(page: Page): Locator {
  return page.getByRole("main");
}

async function typeOf(
  words: Locator,
): Promise<{ size: string; weight: string }> {
  return words.evaluate((element) => {
    const { fontSize, fontWeight } = getComputedStyle(element);
    return { size: fontSize, weight: fontWeight };
  });
}

/** Where the line above a row starts and ends, in from the row's own edges. */
async function lineAbove(
  row: Locator,
): Promise<{ start: string; end: string; height: string } | undefined> {
  return row.evaluate((element) => {
    const line = getComputedStyle(element, "::before");
    return line.content === "none"
      ? undefined
      : {
          start: line.insetInlineStart,
          end: line.insetInlineEnd,
          height: line.height,
        };
  });
}

const INSET_LINE = { start: "24px", end: "24px", height: "1px" };

test("stands a page's cards 32px in from its sides and 24px under its title", async ({
  page,
}) => {
  await page.goto("/settings/general");
  const title = await boxOf(
    page.getByRole("heading", { level: 1, name: "General" }),
  );
  const card = await boxOf(
    page.getByRole("region", { name: "Omnileaf opens on" }),
  );
  const pane = await boxOf(main(page));

  expect(card.y - (title.y + title.height)).toBe(UNDER_TITLE);
  expect(title.x).toBe(card.x);
  expect(pane.x + pane.width - (card.x + card.width)).toBe(SIDE);
});

for (const width of [840, 900, 1280]) {
  for (const { path, first } of [
    { path: "general", first: "Settings" },
    { path: "library/tabs", first: "Back to Library" },
  ]) {
    test(`starts the trail of ${path} 16px in from its pane, whole in the largest text, in a window ${String(width)} wide`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await setTextScale(page, LARGE);
      await page.goto(`/settings/${path}`);
      const trail = page.getByRole("navigation", { name: "Breadcrumb" });
      const bar = await boxOf(trail.locator(".."));

      const start = await boxOf(
        trail.locator("..").getByRole("link", { name: first, exact: true }),
      );

      expect(start.x - bar.x).toBe(TRAIL_INSET);
      expect(await sidewaysOverflow(page, "nav")).toEqual([]);
    });
  }
}

test("lets a long trail reach 16px short of its pane's far side", async ({
  page,
}) => {
  await page.setViewportSize({ width: 840, height: 800 });
  await setTextScale(page, LARGE);
  await page.goto("/settings/privacy/screenshot-mode");
  const trail = page.getByRole("navigation", { name: "Breadcrumb" });

  const bar = await boxOf(trail.locator(".."));
  const end = await boxOf(trail);

  expect(bar.x + bar.width - (end.x + end.width)).toBe(TRAIL_INSET);
});

test("chooses the language and the time format from a list in their rows", async ({
  page,
}) => {
  await page.goto("/settings/general");
  const language = page.getByRole("combobox", { name: "Language" });
  const time = page.getByRole("combobox", { name: "Time format" });
  const dates = page.getByRole("region", { name: "Dates and numbers" });

  await expect(language).toHaveValue("system");
  await expect(dates.getByRole("combobox")).toHaveCount(1);
  await time.selectOption({ label: "12-hour" });
  await page.reload();

  await expect(time.locator("option:checked")).toHaveText("12-hour");
  await expect(page.getByRole("link", { name: /^Language/ })).toHaveCount(0);
});

test("keeps the language chosen, and the focus on its list", async ({
  page,
}) => {
  await page.goto("/settings/general");
  const language = page.getByRole("combobox", { name: "Language" });

  await language.focus();
  await language.selectOption("en");

  await expect(language).toHaveValue("en");
  await expect(language).toBeFocused();
  await page.reload();
  await expect(language).toHaveValue("en");
});

test("shows the time format's whole name in its list", async ({ page }) => {
  await page.goto("/settings/general");
  const field = page.getByRole("combobox", { name: "Time format" });

  const fits = await field.evaluate((select: HTMLSelectElement) => {
    const style = getComputedStyle(select);
    const pen = document.createElement("canvas").getContext("2d");
    if (pen === null) {
      throw new Error("no canvas to measure words on");
    }
    pen.font = style.font;
    const words = pen.measureText(
      select.selectedOptions[0]?.textContent.trim() ?? "",
    ).width;
    return (
      words <=
      select.clientWidth -
        Number.parseFloat(style.paddingInlineStart) -
        Number.parseFloat(style.paddingInlineEnd)
    );
  });

  expect(fits).toBe(true);
});

test("sets every row's name in the same medium type", async ({ page }) => {
  await page.goto("/settings/advanced");
  const undo = page.getByRole("region", { name: "Undo" });
  for (const words of [
    undo.getByText("Offer Undo", { exact: true }),
    undo.getByText("Keep Undo for", { exact: true }),
    undo.getByText("Hold it while hovered or focused"),
    main(page).getByText("Animations", { exact: true }),
  ]) {
    expect(await typeOf(words)).toEqual(NAME);
  }

  await page.goto("/settings/general");
  expect(
    await typeOf(main(page).getByText("History", { exact: true })),
  ).toEqual(NAME);

  await page.goto("/settings/storage");
  expect(await typeOf(page.getByText("Cached pages", { exact: true }))).toEqual(
    NAME,
  );
});

test("starts a card's words 24px in, with the lines between its rows as long as them", async ({
  page,
}) => {
  await page.goto("/settings/advanced");
  const undo = page.getByRole("region", { name: "Undo" });
  const card = await boxOf(undo);
  const heading = await boxOf(undo.getByText("Undo", { exact: true }));
  const first = undo.getByRole("switch", { name: "Offer Undo" });
  const hold = undo.getByRole("switch", { name: /^Hold it/ });

  expect(
    (await boxOf(undo.getByText("Offer Undo", { exact: true }))).x - card.x,
  ).toBe(CARD_INSET);
  expect(heading.x).toBeGreaterThanOrEqual(card.x);
  expect(await lineAbove(first)).toBeUndefined();
  expect(await lineAbove(hold)).toEqual(INSET_LINE);
  expect((await boxOf(hold)).height).toBe(ROW);
});

test("gives a card of one row 6px above and below it", async ({ page }) => {
  await page.goto("/settings/library/adult-content");
  const row = page.getByRole("switch", { name: /age ratings/ });
  const card = row.locator("../..");

  expect((await boxOf(card)).height).toBe(
    (await boxOf(row)).height + 2 * CARD_PAD,
  );
});

test("keeps the home folder's place in a well of its own, its note in the same card", async ({
  page,
}) => {
  await page.goto("/settings/library");
  const home = page.getByRole("region", { name: "Home folder" });
  const well = home.locator("code");
  const note = home.getByText(/^Progress, settings and backups/);

  await expect(well).toHaveCSS(
    "background-color",
    await tokenColour(page, "--muted"),
  );
  const title = await boxOf(home.getByRole("heading"));
  const wellBox = await boxOf(well);
  const noteBox = await boxOf(note);
  const card = await boxOf(home.locator("> div").first());
  expect(wellBox.y).toBeGreaterThan(title.y + title.height);
  expect(wellBox.x - card.x).toBe(CARD_INSET);
  expect(card.x + card.width - (wellBox.x + wellBox.width)).toBe(CARD_INSET);
  expect(noteBox.y).toBeGreaterThan(wellBox.y + wellBox.height);
  expect(noteBox.y + noteBox.height).toBeLessThan(card.y + card.height);
});

test("lines folder icons up with their card's words and keeps Move", async ({
  page,
}) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  const heading = folders.getByRole("heading", { name: "Folders" });
  const wordsStart = await heading.evaluate(
    (element) =>
      element.getBoundingClientRect().x +
      Number.parseFloat(getComputedStyle(element).paddingInlineStart),
  );
  const row = folders.getByRole("listitem").first();
  const icon = await boxOf(row.locator('[data-slot="item-media"]'));

  expect(Math.abs(icon.x - wordsStart)).toBeLessThanOrEqual(ALIGNED);
  await expect(row.getByRole("button")).toHaveCount(3);
});

test("writes and outlines Add a folder in the accent", async ({ page }) => {
  await page.goto("/settings/library");
  const add = page.getByRole("button", { name: "Add a folder" });
  const accent = await tokenColour(page, "--primary");

  await expect(add).toHaveCSS("color", accent);
  await expect(add).toHaveCSS("border-top-color", accent);
});

test("leaves reading the folders again to Settings > Library", async ({
  page,
}) => {
  await page.goto("/settings/advanced");

  await expect(page.getByRole("region", { name: "Undo" })).toBeVisible();
  await expect(
    page.getByRole("switch", { name: /^Check folders/ }),
  ).toHaveCount(0);
});

test("fills the wells of the icons that lead to a page", async ({ page }) => {
  await page.goto("/settings/library");
  const row = page.getByRole("link", { name: /^Library tabs/ });
  const well = row.locator("> span").first();

  await expect(well).toHaveCSS(
    "background-color",
    await tokenColour(page, "--muted"),
  );
  expect(Math.round((await boxOf(well)).x - (await boxOf(row)).x)).toBe(
    ENTRY_INSET,
  );

  await page.goto("/settings/about");
  await expect(
    page
      .getByRole("link", { name: /^Report a problem/ })
      .locator("span[aria-hidden]")
      .first(),
  ).toHaveCSS("background-color", await tokenColour(page, "--muted"));
});

test("chooses tap zones from one track and draws a line over each row under it", async ({
  page,
}) => {
  await page.goto("/settings/reading");
  const zones = page.getByRole("region", { name: "Tap zones" });
  const track = zones.getByRole("radiogroup", { name: "Tap zones" });

  await expect(track.getByRole("radio")).toHaveCount(TAP_ZONES.length);
  for (const name of TAP_ZONES) {
    await expect(track.getByRole("radio", { name, exact: true })).toBeVisible();
  }
  for (const name of ["Tap guide", /^Keep the screen on/]) {
    expect(await lineAbove(zones.getByRole("switch", { name }))).toEqual(
      INSET_LINE,
    );
  }
  await track.getByRole("radio", { name: "L shape" }).click();
  await page.reload();
  await expect(track.getByRole("radio", { name: "L shape" })).toBeChecked();
});

test("replays the tap guide from a button in its row", async ({ page }) => {
  await page.goto("/settings/reading");
  const show = page.getByRole("button", { name: "Replay the tap guide" });

  await expect(show).toHaveText("Show");
  await show.click();

  await expect(
    page.getByText("The guide will show the next time you open a book."),
  ).toBeVisible();
});

test("sets the speed a long strip starts at", async ({ page }) => {
  await page.goto("/settings/reading");
  const speed = page.getByRole("slider", { name: /^Long strip: 3 screens/ });

  await speed.press("ArrowRight");

  await expect(
    page.getByRole("slider", { name: /^Long strip: (?!3 screens)/ }),
  ).toBeVisible();
});

test("writes New category in the accent, with lines short of the card's edges", async ({
  page,
}) => {
  await page.goto("/settings/library/tabs");
  const list = page.getByRole("list", { name: "Library tabs" });
  const create = page.getByRole("button", { name: "New category" });

  await expect(create).toHaveCSS("color", await tokenColour(page, "--primary"));
  const card = await boxOf(list.locator(".."));
  const row = await boxOf(list.getByRole("listitem").nth(1));
  expect(row.x).toBeGreaterThan(card.x);
  expect(row.x + row.width).toBeLessThan(card.x + card.width);
  expect(await typeOf(list.locator("[data-tab-name]").first())).toEqual(NAME);
});

for (const at of [
  { width: 1280, height: 800 },
  { width: 900, height: 700 },
  { width: 840, height: 700 },
]) {
  for (const settingsPage of PAGES) {
    test(`keeps ${settingsPage} inside a window ${String(at.width)} wide, in the largest text too`, async ({
      page,
    }) => {
      await page.setViewportSize(at);
      await page.goto(`/settings/${settingsPage}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await sidewaysOverflow(page)).toEqual([]);

      await setTextScale(page, LARGE);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  }
}

/** The room between the buttons that reorder, rescan and remove one folder. */
async function roomBetweenButtons(
  folders: Locator,
  folder: string,
): Promise<number[]> {
  const [order, rescan, remove] = await Promise.all(
    [`Reading order for ${folder}`, `Rescan ${folder}`, `Remove ${folder}`].map(
      (name) => boxOf(folders.getByRole("button", { name, exact: true })),
    ),
  );
  if (order === undefined || rescan === undefined || remove === undefined) {
    throw new Error("a folder's buttons have no boxes");
  }
  return [
    rescan.x - (order.x + order.width),
    remove.x - (rescan.x + rescan.width),
  ];
}

for (const width of [360, 390, 480, 680, 900, 1280]) {
  for (const scale of [1, LARGE]) {
    test(`keeps a folder's buttons 8px apart in a window ${String(width)} wide at ${String(scale * 100)}% text`, async ({
      browser,
    }) => {
      for (const { name, folder } of FOLDER_SCREENS) {
        const screen = SCREENS.find((one) => one.name === name);
        if (screen === undefined) {
          throw new Error(`no screen named ${name}`);
        }
        const context = await browser.newContext({
          viewport: { width, height: 800 },
        });
        const page = await openFakeApp(context, screen.backend("linux"));
        await setTextScale(page, scale);
        await visit(page, screen, "linux");

        if (folder !== undefined) {
          const folders = page.getByRole("region", { name: "Folders" });
          expect
            .soft(await roomBetweenButtons(folders, folder), name)
            .toEqual([BUTTON_GAP, BUTTON_GAP]);
        }
        expect.soft(await overlaps(page), name).toEqual([]);
        expect.soft(await sidewaysOverflow(page, "body"), name).toEqual([]);
        await context.close();
      }
    });
  }
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const settingsPage of ["general", "library", "reading", "about"]) {
    test(`has no accessibility violations on ${settingsPage} in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/settings/${settingsPage}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }
}
