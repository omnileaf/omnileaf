import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  settle,
  test,
} from "./fixtures.ts";
import { panelAtRest } from "./panel-at-rest.ts";
import {
  BOOK_ID,
  BOOK_SERIES_ID,
  pressControl,
  readerBackend,
  servePages,
} from "./reader-book.ts";
import { showReadingSettingsTab } from "./reading-settings-tabs.ts";

const TOUCH_TARGET = 48;
const SAVED_PRESET = "Evening scans";
const SIDE = 16;
const PAGED_FIELDS = {
  Page: [
    "Preset",
    "Apply to",
    "Reading mode",
    "Page layout",
    "Fit page to",
    "Page filter",
  ],
  Controls: [
    "Apply to",
    "Controls",
    "Tap zones",
    "Left",
    "Middle",
    "Right",
    "Page turn",
  ],
  Session: ["Duration"],
} as const;
const STRIP_FIELDS = {
  Page: ["Preset", "Apply to", "Reading mode", "Page filter"],
  Controls: ["Apply to", "Tap to scroll", "Speed", "Save the speed for"],
  Session: ["Duration"],
} as const;
const THEMES = [
  { colorScheme: "dark", controls: "dark" },
  { colorScheme: "light", controls: "dark" },
  { colorScheme: "light", controls: "matchApp" },
] as const;

interface Opening {
  readonly controls?: "dark" | "matchApp";
  readonly mode?: "automatic" | "longStrip";
}

async function openSettings(
  page: Page,
  { controls = "dark", mode = "automatic" }: Opening = {},
): Promise<Locator> {
  await page.addInitScript(
    (entries) => {
      for (const [key, value] of entries) {
        localStorage.setItem(key, value);
      }
    },
    [
      ["omnileaf.readerGuide.leftToRight", "seen"],
      ["omnileaf.readerGuide.longStrip", "seen"],
      ["omnileaf.readerGuide.zones.custom", "seen"],
      [`omnileaf.readingDirection.${BOOK_SERIES_ID}`, mode],
      [
        "omnileaf.readerSettings.all",
        JSON.stringify({ controls, tapZones: "custom" }),
      ],
      [
        "omnileaf.readingPresets",
        JSON.stringify([
          { name: SAVED_PRESET, preset: { pageFilter: "sepia" } },
        ]),
      ],
    ] as const,
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(page.locator("[data-shown-page], [data-strip]")).toBeVisible();
  if (
    await page.getByRole("button", { name: "Show the controls" }).isVisible()
  ) {
    await page.keyboard.press("m");
  }
  await pressControl(
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
  await panelAtRest(page);
  const sheet = page.getByRole("dialog", { name: "Reading settings" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Expand", exact: true }).click();
  await settle(sheet);
  return sheet;
}

function fieldNamed(sheet: Locator, name: string): Locator {
  return sheet.getByRole("combobox", { name, exact: true });
}

async function expectFieldsDrawnAs(
  sheet: Locator,
  look: Awaited<ReturnType<typeof lookOf>>,
  fields: typeof PAGED_FIELDS | typeof STRIP_FIELDS,
): Promise<void> {
  for (const tab of ["Page", "Controls", "Session"] as const) {
    await showReadingSettingsTab(sheet.page(), tab);
    for (const name of fields[tab]) {
      expect.soft(await lookOf(fieldNamed(sheet, name)), name).toEqual(look);
    }
    await expect(sheet.getByRole("combobox")).toHaveCount(fields[tab].length);
  }
}

/** Everything a reader sees of a closed field but its words and its width, so two fields can be compared with each other. */
function lookOf(field: Locator) {
  return field.evaluate((element) => {
    const label =
      element instanceof HTMLButtonElement ? element.labels[0] : undefined;
    const row = element.closest("[data-slot=setting-row]");
    const arrow = element.querySelector("[data-icon]");
    const value = element.querySelector("span");
    if (
      label === undefined ||
      row === null ||
      arrow === null ||
      value === null
    ) {
      throw new Error("the field has no label, value or arrow");
    }
    const box = element.getBoundingClientRect();
    const labelBox = label.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const style = getComputedStyle(element);
    const typeOf = (words: Element) => {
      const { color, fontSize, fontWeight, letterSpacing, lineHeight } =
        getComputedStyle(words);
      return { color, fontSize, fontWeight, letterSpacing, lineHeight };
    };
    return {
      background: style.backgroundColor,
      border: [
        style.borderTopWidth,
        style.borderTopStyle,
        style.borderTopColor,
      ],
      bottomBorder: [style.borderBottomWidth, style.borderBottomColor],
      radius: style.borderTopLeftRadius,
      shadow: style.boxShadow,
      height: box.height,
      valueStart: value.getBoundingClientRect().left - box.left,
      valueType: typeOf(value),
      arrow: {
        icon: arrow.getAttribute("data-icon"),
        colour: getComputedStyle(arrow).color,
        turned: getComputedStyle(arrow).rotate,
      },
      label: {
        type: typeOf(label),
        background: getComputedStyle(label).backgroundColor,
        start: labelBox.left - rowBox.left,
        middle: Math.round(
          labelBox.top + labelBox.height / 2 - box.top - box.height / 2,
        ),
      },
      row: {
        start: rowBox.left,
        end: innerWidth - rowBox.right,
        height: rowBox.height,
        divider: getComputedStyle(row).borderBottomWidth,
      },
    };
  });
}

test.describe(
  "the drop-downs in Reading settings on an Android phone",
  { tag: "@native" },
  () => {
    test.use({
      backend: readerBackend(DEFAULT_BACKEND),
      reducedMotion: "reduce",
    });
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's rows");
    });

    for (const { colorScheme, controls } of THEMES) {
      const bars = controls === "dark" ? "dark" : "matching";
      test(`draws every drop-down as the Reading mode row in the ${colorScheme} theme with ${bars} bars`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        const sheet = await openSettings(page, { controls });
        const mode = await lookOf(fieldNamed(sheet, "Reading mode"));

        expect(mode.label).toMatchObject({ start: 0, middle: 0 });
        expect(mode.row).toMatchObject({
          start: SIDE,
          end: SIDE,
          divider: "1px",
        });
        await expectFieldsDrawnAs(sheet, mode, PAGED_FIELDS);
      });
    }

    test("draws every drop-down of a long strip's settings as its Preset row", async ({
      page,
    }) => {
      const sheet = await openSettings(page, { mode: "longStrip" });
      const preset = await lookOf(fieldNamed(sheet, "Preset"));

      expect(preset.label.middle).toBe(0);
      await expectFieldsDrawnAs(sheet, preset, STRIP_FIELDS);
    });

    test("turns the arrow of Preset while its menu is open, as Reading mode does", async ({
      page,
    }) => {
      const sheet = await openSettings(page);
      const openLook = async (name: string) => {
        await fieldNamed(sheet, name).tap();
        await expect(page.getByRole("listbox", { name })).toBeVisible();
        const look = await lookOf(fieldNamed(sheet, name));
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox", { name })).toHaveCount(0);
        return look;
      };

      const closed = await lookOf(fieldNamed(sheet, "Preset"));
      const preset = await openLook("Preset");

      expect(preset).toEqual(await openLook("Reading mode"));
      expect(preset.arrow.turned).not.toEqual(closed.arrow.turned);
    });

    for (const { tab, name } of [
      { tab: "Page", name: "Page filter" },
      { tab: "Controls", name: "Page turn" },
    ] as const) {
      test(`outlines the open ${name} menu and ends it where its field ends`, async ({
        page,
      }) => {
        const sheet = await openSettings(page);
        await showReadingSettingsTab(page, tab);
        const field = fieldNamed(sheet, name);
        await field.tap();
        const menu = page.getByRole("listbox", { name });
        await expect(menu).toBeVisible();
        await settle(menu);
        const divider = await field.evaluate((element) => {
          const row = element.closest("[data-slot=setting-row]");
          return row === null ? "" : getComputedStyle(row).borderBottomColor;
        });
        const [fieldBox, menuBox] = [await boxOf(field), await boxOf(menu)];

        await expect(menu).toHaveCSS("border-top-width", "1px");
        await expect(menu).toHaveCSS("border-top-color", divider);
        expect(menuBox.x + menuBox.width).toBeCloseTo(
          fieldBox.x + fieldBox.width,
          0,
        );
        expect(menuBox.width).toBeGreaterThanOrEqual(fieldBox.width);
      });
    }

    test("fills the preset form's row with Save preset beside a plain Cancel", async ({
      page,
    }) => {
      const sheet = await openSettings(page);
      await sheet.getByRole("button", { name: "Save preset" }).tap();
      const field = await boxOf(
        sheet.getByRole("textbox", { name: "Preset name" }),
      );
      const cancel = sheet.getByRole("button", { name: "Cancel" });
      const save = await boxOf(
        sheet.getByRole("button", { name: "Save preset" }),
      );
      const left = await boxOf(cancel);

      await expect(cancel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      expect(left.x).toBeCloseTo(field.x, 0);
      expect(left.y).toBeCloseTo(save.y, 0);
      expect(save.x + save.width).toBeCloseTo(field.x + field.width, 0);
      expect(save.width).toBeGreaterThan(field.width / 2);
    });

    test("keeps Preset's buttons at 48px beside it, level with it, while one is tried", async ({
      page,
    }) => {
      const sheet = await openSettings(page);
      const preset = fieldNamed(sheet, "Preset");
      await expect(preset).toHaveText("Custom");
      const expectBeside = async (names: readonly string[]) => {
        const field = await boxOf(preset);
        let end = field.x + field.width;
        for (const name of names) {
          const button = await boxOf(
            sheet.getByRole("button", { name, exact: true }),
          );
          expect(button.width).toBeGreaterThanOrEqual(TOUCH_TARGET);
          expect(button.height).toBeGreaterThanOrEqual(TOUCH_TARGET);
          expect(button.x).toBeGreaterThanOrEqual(end);
          expect(button.y + button.height / 2).toBeCloseTo(
            field.y + field.height / 2,
            0,
          );
          end = button.x + button.width;
        }
      };
      await expectBeside(["Save preset"]);

      await preset.tap();
      await page.getByRole("option", { name: SAVED_PRESET }).tap();
      await expect(preset).toHaveText(SAVED_PRESET);

      await expectBeside([
        "Delete preset",
        "Cancel preset preview",
        "Apply preset",
      ]);
      const dimmed = page.locator("[inert]").filter({
        has: page.locator("[data-reading-mode]"),
      });
      await expect(dimmed).toHaveCSS("opacity", "0.5");
      expect(
        await preset.evaluate((field) => field.closest("[inert]") === null),
      ).toBe(true);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in Reading settings with matching bars in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openSettings(page, { controls: "matchApp" });

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

test.describe(
  "custom tap zones in Settings > Reader on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(async ({ page, platform }) => {
      test.skip(platform !== "android", "Android's list rows");
      await page.addInitScript(() => {
        localStorage.setItem(
          "omnileaf.readerSettings.all",
          JSON.stringify({ tapZones: "custom" }),
        );
      });
    });

    test("sets each zone as a row like Tap zones above it, opening a choice dialog", async ({
      page,
    }) => {
      await page.goto("/settings/reading");
      const rowLook = async (row: Locator) => {
        const { x, width, height } = await boxOf(row);
        const start = (await boxOf(row.locator("span span").first())).x;
        return { x, width, height, start };
      };
      const zones = await rowLook(
        page.getByRole("button", { name: /^Tap zones/ }),
      );

      for (const name of ["Left", "Middle", "Right"]) {
        const row = page.getByRole("button", { name: new RegExp(`^${name} `) });
        await expect(row).toHaveAttribute("aria-haspopup", "dialog");
        expect.soft(await rowLook(row), name).toEqual(zones);
      }
      await expect(page.getByRole("combobox")).toHaveCount(0);

      await page.getByRole("button", { name: /^Left / }).tap();
      await page
        .getByRole("dialog", { name: "Left" })
        .getByRole("radio", { name: "Menu" })
        .tap();
      await expect(page.getByRole("button", { name: /^Left / })).toHaveText(
        /Menu/,
      );
      await expect(page.getByRole("button", { name: /^Middle / })).toHaveText(
        /Previous page/,
      );
    });
  },
);
