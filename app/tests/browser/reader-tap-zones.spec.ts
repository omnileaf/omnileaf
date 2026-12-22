import type { Locator, Page } from "@playwright/test";

import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
} from "./fixtures.ts";
import {
  BOOK_ID,
  BOOK_TITLE,
  PAGE_COUNT,
  readerBackend,
  readerBook,
  servePages,
} from "./reader-book.ts";

const LOOK_KEY = "omnileaf.readerSettings.all";
const GUIDES_SEEN = [
  "omnileaf.readerGuide.leftToRight",
  "omnileaf.readerGuide.zones.lShape",
  "omnileaf.readerGuide.zones.off",
  "omnileaf.readerGuide.zones.custom",
  "omnileaf.readerGuide.zones.leftHand",
  "omnileaf.readerGuide.zones.rightHand",
];

test.use({
  backend: readerBackend(DEFAULT_BACKEND, {
    reading: { state: "started", page: 14 },
    startPage: 13,
  }),
});

async function openBookWith(
  page: Page,
  look: object,
  seen: readonly string[] = GUIDES_SEEN,
): Promise<void> {
  await page.addInitScript(
    ({ key, value, guides }) => {
      localStorage.setItem(key, value);
      for (const guide of guides) {
        localStorage.setItem(guide, "seen");
      }
    },
    { key: LOOK_KEY, value: JSON.stringify(look), guides: [...seen] },
  );
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: BOOK_TITLE }),
  ).toBeAttached();
}

function slider(page: Page): Locator {
  return page.getByRole("slider", { name: "Page" });
}

async function expectOnPage(page: Page, number: number): Promise<void> {
  await expect(slider(page)).toHaveAttribute(
    "aria-valuetext",
    `Page ${String(number)} of ${String(PAGE_COUNT)}`,
  );
}

async function tapAt(page: Page, across: number, down: number): Promise<void> {
  const zones = page.locator("[data-tap-zones]");
  const box = await zones.boundingBox();
  if (box === null) {
    throw new Error("the tap zones are not on screen");
  }
  await page.mouse.click(box.x + box.width * across, box.y + box.height * down);
}

test("turns back from the top and the left, and on from the right and the bottom, with L-shaped zones", async ({
  page,
}) => {
  await openBookWith(page, { tapZones: "lShape" });
  await expectOnPage(page, 14);

  await tapAt(page, 0.5, 0.1);
  await expectOnPage(page, 13);
  await tapAt(page, 0.9, 0.5);
  await expectOnPage(page, 14);
  await tapAt(page, 0.5, 0.9);
  await expectOnPage(page, 15);
  await tapAt(page, 0.1, 0.5);

  await expectOnPage(page, 14);
});

test("turns no page with a tap once zones are off, though a swipe still turns", async ({
  page,
}) => {
  await openBookWith(page, { tapZones: "off" });

  await tapAt(page, 0.9, 0.5);
  await expectOnPage(page, 14);
  await expect(page.getByRole("button", { name: "Next page" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expectOnPage(page, 15);

  const surface = page.locator("[data-tap-zones]");
  const { x, y, width, height } = await boxOf(surface);
  const pointer = {
    pointerType: "touch",
    isPrimary: true,
    clientY: y + height / 2,
  };
  await surface.dispatchEvent("pointerdown", {
    ...pointer,
    clientX: x + width * 0.8,
  });
  await surface.dispatchEvent("pointerup", {
    ...pointer,
    clientX: x + width * 0.2,
  });

  await expectOnPage(page, 16);
});

test("shows how the L-shaped zones work the first time", async ({ page }) => {
  await openBookWith(page, { tapZones: "lShape" }, [GUIDES_SEEN[0] ?? ""]);

  const guide = page.getByRole("note", { name: "Tap zones: L shape" });
  await expect(guide).toContainText(
    "Left and top go back; right and bottom go forward. The middle shows the controls.",
  );
  await guide.getByRole("button", { name: "Got it" }).click();

  await expect(guide).toHaveCount(0);
});

test("chooses the tap zones in Reading settings", async ({ page }) => {
  await openBookWith(page, {});
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();

  await choose(page, "Tap zones", "L shape");
  await expect(page.getByRole("button", { name: "Next page" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Previous page" })).toHaveCount(
    2,
  );
});

test("starts every series with the tap zones chosen in Settings > Reader", async ({
  page,
}) => {
  await page.goto("/settings/reading");
  await choose(page, "Tap zones", "Off");

  const stored = await page.evaluate(
    (key) => localStorage.getItem(key),
    LOOK_KEY,
  );

  expect(JSON.parse(stored ?? "{}")).toMatchObject({ tapZones: "off" });
});

async function choose(
  page: Page,
  field: string,
  option: string,
): Promise<void> {
  await page.getByRole("combobox", { name: field, exact: true }).click();
  await page
    .getByRole("listbox", { name: field, exact: true })
    .getByRole("option", { name: option, exact: true })
    .click();
}

test("uses the global arrangement after reload and keeps a series swap local", async ({
  page,
}) => {
  await page.goto("/settings/reading");
  await choose(page, "Tap zones", "Custom");

  const left = page.getByRole("combobox", { name: "Left", exact: true });
  await left.press("Enter");
  await expect(page.getByRole("listbox", { name: "Left" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(left).toHaveText("Menu");
  const preview = page.getByRole("list", { name: "Tap zone preview" });
  await expect(preview.getByRole("listitem")).toHaveText([
    "Left Menu",
    "Middle Previous page",
    "Right Next page",
  ]);

  await page.reload();
  await expect(left).toHaveText("Menu");
  await expect(accessibilityViolations(page)).resolves.toEqual([]);

  await page.addInitScript((keys) => {
    for (const key of keys) {
      localStorage.setItem(key, "seen");
    }
  }, GUIDES_SEEN);
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
  const zones = page.locator("[data-tap-zones] > button");
  await expect(zones.nth(1)).toHaveAccessibleName("Previous page");
  await page
    .getByRole("button", { name: "Reading settings", exact: true })
    .click();
  await page.getByRole("radio", { name: "This series" }).click();
  await choose(page, "Right", "Previous page");

  await page.reload();
  await expect(zones.nth(1)).toHaveAccessibleName("Next page");
  await expect(zones.nth(2)).toHaveAccessibleName("Previous page");

  await page.goto("/settings/reading");
  await expect(
    page.getByRole("combobox", { name: "Right", exact: true }),
  ).toHaveText("Next page");
});

test("keeps a custom preview readable with expanded translations", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("omnileaf.language", "en-XA");
    localStorage.setItem(
      "omnileaf.readerSettings.all",
      JSON.stringify({ tapZones: "custom" }),
    );
  });
  await page.goto("/settings/reading");

  const preview = page.getByRole("list", { name: /⟦/ });
  await expect(preview.getByRole("listitem")).toHaveCount(3);
  for (const cell of await preview.getByRole("listitem").all()) {
    await expect(cell).toContainText("⟦");
    expect(
      await cell.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
});

test.describe("read right to left", () => {
  test.use({
    backend: {
      ...readerBackend(DEFAULT_BACKEND),
      openBook: () => ({
        ...readerBook({
          reading: { state: "started", page: 14 },
          startPage: 13,
        }),
        readingDirection: "rightToLeft",
      }),
    },
  });

  test("matches the guide to the physical zones while arrows still follow reading order", async ({
    page,
  }) => {
    await openBookWith(
      page,
      {
        tapZones: "custom",
        customTapZones: { left: "controls", middle: "next", right: "previous" },
      },
      [],
    );

    const guide = page.getByRole("note");
    await expect(guide).toContainText(
      "Left: Menu. Middle: Next page. Right: Previous page.",
    );
    await guide.getByRole("button", { name: "Got it" }).click();

    await expectOnPage(page, 14);
    await tapAt(page, 0.9, 0.5);
    await expectOnPage(page, 13);
    await tapAt(page, 0.5, 0.5);
    await expectOnPage(page, 14);
    await page.keyboard.press("ArrowLeft");
    await expectOnPage(page, 15);
    const menu = page.locator("[data-tap-zones] > button").first();
    await expect(menu).toHaveAccessibleName(/the controls/);
    const label = await menu.getAttribute("aria-label");
    await menu.press("Enter");
    await expect(menu).not.toHaveAttribute("aria-label", label ?? "");
  });
});
