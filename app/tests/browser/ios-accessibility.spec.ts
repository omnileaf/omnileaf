import type { Locator, Page } from "@playwright/test";

import pseudo from "../../messages/en-XA.json" with { type: "json" };
import { CommandFailure } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  IPAD_USER_AGENT,
  IPHONE_USER_AGENT,
  LARGEST_TEXT_SCALE,
  lengthOf,
  onPlatform,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import {
  BOOK_ID,
  NOT_STARTED,
  READER_MORE,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";
import { sampleSeries } from "./series-catalog.ts";

const BOLD_TEXT = "Bold text";
const REDUCE_MOTION = "Reduce motion";
const SOLID_BARS = "Solid bars instead of see-through";
const HIGHER_CONTRAST = "Higher contrast";
const LARGER_TARGETS = "Larger tap targets";
const SWITCHES = [
  BOLD_TEXT,
  REDUCE_MOTION,
  SOLID_BARS,
  HIGHER_CONTRAST,
  LARGER_TARGETS,
];
const OPEN_IN_SETTINGS = "Open Omnileaf in Settings";
const TARGET_PX = 44;
const LARGER_TARGET_PX = 52;
const LARGEST_GROWTH = 1.3;
const LARGE_SYSTEM_BODY = 51;
const SHORT_HOLD_MS = 350;
const PAUSED_AHEAD_MS = 10_000;
const LIBRARY = sampleSeries(6);

interface Reports {
  send: (isOn: boolean) => Promise<void>;
}

let boldTextReports: Reports | undefined;
let transparencyReports: Reports | undefined;

const FOLLOWS_SYSTEM = {
  watchSystemBoldText: (channel: Reports) => {
    boldTextReports = channel;
    return null;
  },
  watchSystemReducedTransparency: (channel: Reports) => {
    transparencyReports = channel;
    return null;
  },
};

let settingsOpened = 0;
let opensSettings = true;

testOnlyInItsWebview("ios");

test.use({
  platform: "ios",
  backend: {
    ...DEFAULT_BACKEND,
    ...FOLLOWS_SYSTEM,
    appInfo: onPlatform("ios").backend.appInfo,
    librarySeries: () => ({ series: LIBRARY, next: null }),
    librarySeriesCount: () => LIBRARY.length,
    openSystemSettings: () => {
      if (!opensSettings) {
        throw new CommandFailure({
          code: "systemSettingsUnavailable",
          message: "the settings could not be opened",
        });
      }
      settingsOpened += 1;
      return null;
    },
  },
});

test.beforeEach(async ({ page }) => {
  settingsOpened = 0;
  opensSettings = true;
  boldTextReports = undefined;
  transparencyReports = undefined;
  await page.emulateMedia({
    colorScheme: "light",
    contrast: "no-preference",
    reducedMotion: "no-preference",
  });
});

async function openAccessibility(page: Page): Promise<void> {
  await page.goto("/settings/accessibility");
  await expect(title(page)).toBeVisible();
}

async function systemAsksForBoldText(isBold: boolean): Promise<void> {
  await expect.poll(() => boldTextReports).toBeDefined();
  await boldTextReports?.send(isBold);
}

async function systemReducesTransparency(isReduced: boolean): Promise<void> {
  await expect.poll(() => transparencyReports).toBeDefined();
  await transparencyReports?.send(isReduced);
}

function title(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "Accessibility" });
}

function toggle(page: Page, name: string): Locator {
  return page.getByRole("switch", { name });
}

async function choose(page: Page, group: string, name: string): Promise<void> {
  const choice = page
    .getByRole("radiogroup", { name: group })
    .getByRole("radio", { name, exact: true });
  await choice.click();
  await expect(choice).toBeChecked();
}

function segmentWords(page: Page, name: string): Locator {
  return page
    .getByRole("radio", { name, exact: true })
    .getByText(name, { exact: true })
    .and(page.locator(":not([aria-hidden])"));
}

function sizeOf(words: Locator): Promise<number> {
  return words.evaluate((shown) =>
    Number.parseFloat(getComputedStyle(shown).fontSize),
  );
}

function weightOf(words: Locator): Promise<number> {
  return words.evaluate((shown) => Number(getComputedStyle(shown).fontWeight));
}

function rootMark(page: Page, name: string): Promise<string | null> {
  return page.evaluate(
    (attribute) => document.documentElement.getAttribute(attribute),
    name,
  );
}

test.describe(
  "Settings › Accessibility on iPhone and iPad",
  { tag: "@native" },
  () => {
    test("opens from Settings with its choices in the order drawn, all off", async ({
      page,
    }) => {
      await page.goto("/settings");
      await page.getByRole("link", { name: /^Accessibility/u }).click();
      await expect(title(page)).toBeVisible();

      const switches = page.getByRole("switch");
      await expect(switches).toHaveCount(SWITCHES.length);
      for (const [index, name] of SWITCHES.entries()) {
        await expect(switches.nth(index)).toHaveAccessibleName(name);
        await expect(switches.nth(index)).not.toBeChecked();
      }
      await expect(
        page.getByRole("radio", { name: "System", exact: true }),
      ).toBeChecked();
      await expect(
        page.getByRole("radio", { name: "Medium", exact: true }),
      ).toBeChecked();
    });

    test("says which of the system's settings each choice starts from", async ({
      page,
    }) => {
      await openAccessibility(page);

      await expect(toggle(page, LARGER_TARGETS)).not.toHaveAttribute(
        "aria-describedby",
      );
      await expect(toggle(page, BOLD_TEXT)).toHaveAccessibleDescription(
        /Bold Text setting\.$/u,
      );
      await expect(toggle(page, SOLID_BARS)).toHaveAccessibleDescription(
        /^Reader controls get a solid background\. .*Reduce Transparency setting\.$/u,
      );
      await expect(toggle(page, HIGHER_CONTRAST)).toHaveAccessibleDescription(
        /Increase Contrast setting\.$/u,
      );
      await expect(toggle(page, REDUCE_MOTION)).toHaveAccessibleDescription(
        /Reduce Motion setting\.$/u,
      );
    });

    test("grows the interface's text, and keeps it after a reload", async ({
      page,
    }) => {
      await openAccessibility(page);
      const words = page.getByText(BOLD_TEXT, { exact: true });
      const before = await sizeOf(words);

      await choose(page, "Interface text size", "Largest");
      await expect
        .poll(() => sizeOf(words))
        .toBeCloseTo(before * LARGEST_GROWTH, 1);
      await page.reload();

      await expect
        .poll(() => sizeOf(words))
        .toBeCloseTo(before * LARGEST_GROWTH, 1);
    });

    test("never grows the text past twice its size with a large system text", async ({
      page,
    }) => {
      await openAccessibility(page);
      const words = page.getByText(BOLD_TEXT, { exact: true });
      const before = await sizeOf(words);

      await page.addStyleTag({
        content: `[data-system-text-size] { font-size: ${String(LARGE_SYSTEM_BODY)}px !important; }`,
      });
      await expect
        .poll(() => sizeOf(words))
        .toBeCloseTo(before * LARGEST_TEXT_SCALE, 1);
      await choose(page, "Interface text size", "Largest");

      expect(await sizeOf(words)).toBeCloseTo(before * LARGEST_TEXT_SCALE, 1);
    });

    test("thickens every kind of word with Bold text, and keeps it after a reload", async ({
      page,
    }) => {
      await openAccessibility(page);
      const kinds = [
        title(page),
        page.getByRole("heading", { level: 2, name: "Text" }),
        page.getByText(SOLID_BARS, { exact: true }),
        segmentWords(page, "System"),
        segmentWords(page, "Larger"),
      ];
      const weights = (): Promise<number[]> =>
        Promise.all(kinds.map((words) => weightOf(words)));
      const plain = await weights();
      const areAllThicker = async (): Promise<boolean> =>
        (await weights()).every(
          (weight, index) => weight > (plain[index] ?? 0),
        );

      await toggle(page, BOLD_TEXT).click();
      await expect.poll(areAllThicker).toBe(true);
      await page.reload();

      await expect(toggle(page, BOLD_TEXT)).toBeChecked();
      await expect.poll(areAllThicker).toBe(true);

      await toggle(page, BOLD_TEXT).click();
      await expect.poll(weights).toEqual(plain);
    });

    test("draws Higher contrast once chosen, and keeps it after a reload", async ({
      page,
    }) => {
      await openAccessibility(page);
      expect(await rootMark(page, "data-contrast")).toBeNull();
      const track = await tokenColour(page, "--native-color-switch-off");

      await toggle(page, HIGHER_CONTRAST).click();
      await expect
        .poll(() => tokenColour(page, "--native-color-switch-off"))
        .not.toBe(track);
      await page.reload();

      await expect(toggle(page, HIGHER_CONTRAST)).toBeChecked();
      expect(await rootMark(page, "data-contrast")).toBe("more");
    });

    test("starts from the system's Increase Contrast and follows it while the app is open", async ({
      page,
    }) => {
      await page.emulateMedia({ contrast: "more" });
      await openAccessibility(page);
      await expect(toggle(page, HIGHER_CONTRAST)).toBeChecked();
      expect(await rootMark(page, "data-contrast")).toBe("more");

      await page.emulateMedia({ contrast: "no-preference" });

      await expect(toggle(page, HIGHER_CONTRAST)).not.toBeChecked();
      expect(await rootMark(page, "data-contrast")).toBeNull();
    });

    test("follows Increase Contrast again once Higher contrast is switched on and back off", async ({
      page,
    }) => {
      await openAccessibility(page);
      await toggle(page, HIGHER_CONTRAST).click();
      await toggle(page, HIGHER_CONTRAST).click();

      await page.emulateMedia({ contrast: "more" });

      await expect(toggle(page, HIGHER_CONTRAST)).toBeChecked();
    });

    test("keeps Higher contrast off once chosen, even with Increase Contrast on", async ({
      page,
    }) => {
      await page.emulateMedia({ contrast: "more" });
      await openAccessibility(page);

      await toggle(page, HIGHER_CONTRAST).click();
      await page.reload();

      await expect(toggle(page, HIGHER_CONTRAST)).not.toBeChecked();
      expect(await rootMark(page, "data-contrast")).toBeNull();
    });

    test("starts from the system's Bold Text, follows it while the app is open, and keeps a choice over it", async ({
      page,
    }) => {
      await openAccessibility(page);
      await systemAsksForBoldText(true);
      await expect(toggle(page, BOLD_TEXT)).toBeChecked();
      expect(await rootMark(page, "data-bold-text")).toBe("");

      await systemAsksForBoldText(false);
      await expect(toggle(page, BOLD_TEXT)).not.toBeChecked();

      await systemAsksForBoldText(true);
      await toggle(page, BOLD_TEXT).click();
      boldTextReports = undefined;
      await page.reload();
      await systemAsksForBoldText(true);

      await expect(toggle(page, BOLD_TEXT)).not.toBeChecked();
      expect(await rootMark(page, "data-bold-text")).toBeNull();
    });

    test("starts from the system's Reduce Transparency, follows it while the app is open, and keeps a choice over it", async ({
      page,
    }) => {
      await openAccessibility(page);
      await systemReducesTransparency(true);
      await expect(toggle(page, SOLID_BARS)).toBeChecked();
      expect(await rootMark(page, "data-transparency")).toBe("reduced");
      expect(await rootMark(page, "data-reader-bars")).toBe("solid");

      await systemReducesTransparency(false);
      await expect(toggle(page, SOLID_BARS)).not.toBeChecked();
      expect(await rootMark(page, "data-transparency")).toBeNull();

      await systemReducesTransparency(true);
      await toggle(page, SOLID_BARS).click();
      transparencyReports = undefined;
      await page.reload();
      await systemReducesTransparency(true);

      await expect(toggle(page, SOLID_BARS)).not.toBeChecked();
      expect(await rootMark(page, "data-reader-bars")).toBeNull();
      expect(await rootMark(page, "data-transparency")).toBe("reduced");
    });

    test("turns every animation off and on with Reduce motion", async ({
      page,
    }) => {
      await openAccessibility(page);

      await toggle(page, REDUCE_MOTION).click();
      await expect(toggle(page, REDUCE_MOTION)).toBeChecked();
      await page.goto("/settings/advanced/animations");

      const groups = page.getByRole("main").getByRole("switch");
      await expect(groups.first()).toBeVisible();
      for (const group of await groups.all()) {
        await expect(group).not.toBeChecked();
      }
    });

    test("holds Reduce motion on while the system asks for it", async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openAccessibility(page);

      await expect(toggle(page, REDUCE_MOTION)).toBeChecked();
      await expect(toggle(page, REDUCE_MOTION)).toBeDisabled();
    });

    test("grows the tap targets, and keeps them after a reload", async ({
      page,
    }) => {
      await openAccessibility(page);
      const targets = (): Promise<number[]> =>
        Promise.all([
          lengthOf(page, "--native-spacing-target"),
          lengthOf(page, "--spacing-touch-target"),
        ]);
      expect((await targets())[0]).toBe(TARGET_PX);

      await toggle(page, LARGER_TARGETS).click();
      await expect.poll(targets).toEqual([LARGER_TARGET_PX, LARGER_TARGET_PX]);
      await page.reload();

      await expect(toggle(page, LARGER_TARGETS)).toBeChecked();
      expect(await targets()).toEqual([LARGER_TARGET_PX, LARGER_TARGET_PX]);
    });

    test("starts picking series after a short hold once Short is chosen", async ({
      page,
    }) => {
      await page.clock.install();
      await openAccessibility(page);
      await choose(page, "Long press takes", "Short");
      await page.goto("/");
      const covers = page
        .getByRole("list", { name: "Series" })
        .getByRole("listitem");
      await expect(covers).toHaveCount(LIBRARY.length);
      const pressed = covers.nth(1).locator("a, [role='checkbox']").first();
      const touch = { pointerType: "touch", pointerId: 3, isPrimary: true };
      await page.clock.pauseAt(
        (await page.evaluate(() => Date.now())) + PAUSED_AHEAD_MS,
      );

      await pressed.dispatchEvent("pointerdown", touch);
      await page.clock.runFor(SHORT_HOLD_MS);
      await pressed.dispatchEvent("pointerup", touch);

      await expect(page.getByText("1 selected").first()).toBeVisible();
    });

    test("opens the app's own page in Settings", async ({ page }) => {
      await openAccessibility(page);

      await page.getByRole("button", { name: OPEN_IN_SETTINGS }).click();

      await expect.poll(() => settingsOpened).toBe(1);
    });

    test("says so when Settings can't be opened", async ({ page }) => {
      opensSettings = false;
      await openAccessibility(page);

      await page.getByRole("button", { name: OPEN_IN_SETTINGS }).click();

      await expect(
        page.getByText("Couldn’t open the system’s settings. Try again."),
      ).toBeVisible();
    });

    for (const [device, userAgent] of [
      ["iPhone", IPHONE_USER_AGENT],
      ["iPad", IPAD_USER_AGENT],
    ] as const) {
      test.describe(`on an ${device}`, () => {
        test.use({ userAgent });

        test("names the device its settings start from", async ({ page }) => {
          await openAccessibility(page);

          await expect(page.getByRole("main")).toContainText(
            `Starts from your ${device}’s text size.`,
          );
          await expect(
            toggle(page, HIGHER_CONTRAST),
          ).toHaveAccessibleDescription(
            `Starts from your ${device}’s Increase Contrast setting.`,
          );
        });
      });
    }

    for (const colorScheme of ["light", "dark"] as const) {
      test(`passes the accessibility checks with everything on, in ${colorScheme}`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await openAccessibility(page);
        for (const name of SWITCHES) {
          await toggle(page, name).click();
        }

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);

test.describe(
  "Accessibility in a long language with the largest text",
  { tag: "@native" },
  () => {
    test("keeps every word on the page with Bold text and larger targets on", async ({
      page,
    }) => {
      await page.addInitScript(() => {
        localStorage.setItem("omnileaf.language", "en-XA");
      });
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await page.goto("/settings/accessibility");
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: pseudo.accessibility_title,
        }),
      ).toBeVisible();
      await toggle(page, pseudo.accessibility_bold_text).click();
      await toggle(page, pseudo.accessibility_larger_tap_targets).click();

      expect(await sidewaysOverflow(page)).toEqual([]);
      const plates = page.locator("[data-group-plate]");
      for (const plate of await plates.all()) {
        const edge = await boxOf(plate);
        for (const words of await plate
          .locator("[id$=-label], [id$=-description], [role=radio]")
          .all()) {
          const box = await boxOf(words);
          expect(box.x).toBeGreaterThanOrEqual(edge.x);
          expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width);
        }
      }
    });
  },
);

test.describe("the reader with Solid bars", { tag: "@native" }, () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      ...FOLLOWS_SYSTEM,
      appInfo: onPlatform("ios").backend.appInfo,
      openBook: () => ({ ...readerBook(NOT_STARTED), bookmarkedPages: [] }),
    },
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`gives its floating controls a solid ground, in ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await servePages(page);
      await openAccessibility(page);
      await toggle(page, SOLID_BARS).click();

      await page.goto(`/read/${BOOK_ID}`);
      const more = page.getByRole("button", { name: READER_MORE });
      await expect(more).toBeVisible();

      const ground = await more.evaluate((button) => {
        let drawn: Element | null = button;
        while (drawn !== null) {
          const { backgroundColor } = getComputedStyle(drawn);
          if (backgroundColor !== "rgba(0, 0, 0, 0)") {
            return backgroundColor;
          }
          drawn = drawn.parentElement;
        }
        return undefined;
      });
      expect(ground).toMatch(/^rgb\(/u);
    });
  }
});
