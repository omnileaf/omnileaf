import type { Locator, Page } from "@playwright/test";

import type { LibraryView } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  tokenColour,
} from "./fixtures.ts";
import { sampleLibraryOn, serveSampleArt } from "./screens.ts";
import { openViewOptions, viewOptions } from "./view-options.ts";

const UPRIGHT = { width: 800, height: 1280 } as const;
const SIDEWAYS = { width: 1280, height: 800 } as const;
const PHONE = { width: 412, height: 892 } as const;
const WIDEST_SHEET = 640;
const SECTIONS = ["Layout", "On the library page", "Show on covers"];
const DISPLAYS = ["Grid", "Compact", "Covers", "List"];
const TABLET_SWITCHES = [
  "Category tabs",
  "Stack series covers",
  "Item counts",
  "Continue reading row",
  "Unread count",
  "Volumes and chapters",
  "Language",
  "Reading progress",
  "Downloaded",
  "Continue reading button",
];

/** A library that keeps the view a person chooses, as the app does. */
function libraryWith(change: Partial<LibraryView>): FakeBackend {
  const backend = sampleLibraryOn("android");
  let kept: LibraryView | undefined;
  return {
    ...backend,
    libraryView: async () => {
      kept ??= { ...(await backend.libraryView()), ...change };
      return kept;
    },
    setLibraryView: (view) => {
      kept = view;
      return null;
    },
  };
}

async function openOptions(page: Page): Promise<Locator> {
  await serveSampleArt(page);
  await page.goto("/");
  await settle(page.locator("main"));
  return openViewOptions(page);
}

async function turn(
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await page.setViewportSize(size);
  await expect(viewOptions(page)).toBeVisible();
  await settle(viewOptions(page));
}

function switchNames(options: Locator): Promise<(string | null)[]> {
  return options
    .getByRole("switch")
    .evaluateAll((switches) =>
      switches.map((one) => one.getAttribute("aria-label")),
    );
}

test.describe("View options on an Android tablet", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: UPRIGHT,
    backend: libraryWith({ fitsCoversToWidth: true }),
  });

  test("rises from the foot as a sheet no wider than Material's widest", async ({
    page,
  }) => {
    const options = await openOptions(page);

    const box = await boxOf(options);
    expect(box.width).toBe(WIDEST_SHEET);
    expect(box.x).toBe((UPRIGHT.width - WIDEST_SHEET) / 2);
    expect(box.y + box.height).toBe(UPRIGHT.height);
    await expect(options.getByText("Kept on this tablet.")).toBeVisible();
  });

  test("offers every choice a tablet has sideways, in the same order", async ({
    page,
  }) => {
    const options = await openOptions(page);

    expect(
      await options.getByRole("heading", { level: 3 }).allTextContents(),
    ).toEqual(SECTIONS);
    const displays = options
      .getByRole("radiogroup", { name: "Display" })
      .getByRole("radio");
    await expect(displays).toHaveCount(DISPLAYS.length);
    for (const [index, name] of DISPLAYS.entries()) {
      await expect(displays.nth(index)).toHaveAccessibleName(name);
    }
    expect(await switchNames(options)).toEqual(TABLET_SWITCHES);

    await turn(page, SIDEWAYS);
    expect(await switchNames(options)).toEqual(TABLET_SWITCHES);
  });

  test("names its sections in green, with no line between their rows", async ({
    page,
  }) => {
    const options = await openOptions(page);

    const green = await tokenColour(page, "--color-native-on-button-plain");
    for (const name of SECTIONS) {
      const heading = options.getByRole("heading", { name, exact: true });
      await expect(heading).toHaveCSS("color", green);
    }
    const lines = await options.evaluate(
      (sheet) =>
        [...sheet.querySelectorAll("section *")].filter((element) => {
          const { borderBlockStartWidth, borderBlockEndWidth } =
            getComputedStyle(element);
          return (
            element.getAttribute("role") === null &&
            element.closest("[role=radiogroup], [role=switch]") === null &&
            [borderBlockStartWidth, borderBlockEndWidth].some(
              (width) => width !== "0px",
            )
          );
        }).length,
    );
    expect(lines).toBe(0);
  });

  test("changes the Library behind it with the switches a phone has not", async ({
    page,
  }) => {
    const options = await openOptions(page);
    const count = page.locator("main").getByText(/^\d+ series$/);
    await expect(count.first()).toBeAttached();

    await options.getByRole("switch", { name: "Item counts" }).click();

    await expect(count).toHaveCount(0);
  });

  test("keeps what was chosen, and the options open, through a turn and back", async ({
    page,
  }) => {
    const options = await openOptions(page);
    const covers = options.getByRole("radio", { name: "Covers", exact: true });
    const row = options.getByRole("switch", { name: "Continue reading row" });
    await covers.click();
    await row.click();
    const wasOn = await row.isChecked();

    await turn(page, SIDEWAYS);
    await expect(covers).toBeChecked();
    await expect(row).toBeChecked({ checked: wasOn });
    await turn(page, UPRIGHT);

    await expect(covers).toBeChecked();
    await expect(row).toBeChecked({ checked: wasOn });
    await expect(options.locator(":focus").or(options)).not.toHaveCount(0);
    expect((await boxOf(options)).width).toBe(WIDEST_SHEET);
  });

  test("goes back to the button that opened it, also after a turn", async ({
    page,
  }) => {
    await openOptions(page);
    await turn(page, SIDEWAYS);
    await turn(page, UPRIGHT);

    await page.keyboard.press("Escape");

    await expect(viewOptions(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "View options" }),
    ).toBeFocused();
  });

  test("keeps every part whole at the largest text", async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
    const options = await openOptions(page);

    const display = options.getByRole("radiogroup", { name: "Display" });
    const [name, choices] = await Promise.all([
      boxOf(options.getByText("Display", { exact: true })),
      boxOf(display),
    ]);

    expect(choices.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(await sidewaysOverflow(page, "[role=dialog]")).toEqual([]);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("breaks no accessibility rule", async ({ page }) => {
    await openOptions(page);

    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe(
  "View options with a number of covers chosen on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({
      platform: "android",
      viewport: UPRIGHT,
      backend: libraryWith({
        fitsCoversToWidth: false,
        coversPerRow: { phone: 3, tablet: 7, desktop: 6 },
      }),
    });

    test("offers the tablet's own number, from 3 to 8", async ({ page }) => {
      const options = await openOptions(page);
      await expect(options.getByText("3 to 8 on this tablet")).toBeVisible();
      const more = options.getByRole("button", { name: /more/i });

      await more.click();

      await expect(more).toBeDisabled();
      await expect
        .poll(() =>
          page.locator("main [data-series-id]").evaluateAll((tiles) => {
            const tops = tiles
              .map((tile) => tile.getBoundingClientRect())
              .filter(({ left }) => left < innerWidth)
              .map(({ top }) => top);
            return tops.filter((top) => top === tops[0]).length;
          }),
        )
        .toBe(8);
    });
  },
);

test.describe("View options on an Android phone", { tag: "@native" }, () => {
  test.use({
    platform: "android",
    viewport: PHONE,
    backend: libraryWith({}),
  });

  test("still speaks of the phone and offers what the phone has", async ({
    page,
  }) => {
    const options = await openOptions(page);

    await expect(options.getByText("Kept on this phone.")).toBeVisible();
    await expect(
      options.getByRole("heading", { name: "On the library page" }),
    ).toHaveCount(0);
    await expect(
      options.getByRole("radio", { name: "Covers", exact: true }),
    ).toHaveCount(0);
  });
});
