import type { Locator, Page } from "@playwright/test";

import type { LibraryFolder } from "../../src/lib/ipc/bindings.ts";
import {
  boxOf,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  settle,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";
import { sampleLibraryOn } from "./screens.ts";

const SIDEWAYS = { width: 1280, height: 800 } as const;
const UPRIGHT = { width: 800, height: 1280 } as const;
const TABLETS = [
  { held: "a tablet on its side", viewport: SIDEWAYS },
  { held: "a tablet held upright", viewport: UPRIGHT },
] as const;
const TWO_LINE_ROW = 72;
const TWO_LINES = 44;
const HEADING = 44;
const ONE_LINE_ROW = 56;
const LINE = 1;
const GROUP_GAP = 8;
const ICON_BUTTON = 40;
const BUTTON_STEP = 48;
const WIDEST_LIST = 688;
const LEVEL_THREE =
  "rgba(0, 0, 0, 0.3) 0px 1px 3px 0px, rgba(0, 0, 0, 0.15) 0px 4px 8px 3px";
const FOLDERS = ["Sample Shelf A", "Sample Shelf B"].map(
  (name, index): LibraryFolder => ({
    id: String(index + 2) as LibraryFolder["id"],
    kind: "linked",
    name,
    location: `/storage/emulated/0/${name}`,
    isAvailable: true,
  }),
);
const DEEP_FOLDER: LibraryFolder = {
  id: "2" as LibraryFolder["id"],
  kind: "linked",
  name: "Deep Shelf",
  location: `/storage/emulated/0/${"Sample Shelf/".repeat(8)}Deep Shelf`,
  isAvailable: true,
};
const HOME: LibraryFolder = {
  id: "1" as LibraryFolder["id"],
  kind: "home",
  name: "Omnileaf",
  location: "/storage/emulated/0/Documents/Omnileaf",
  isAvailable: true,
};

const DEEP_HOME: LibraryFolder = {
  ...HOME,
  location: `/storage/emulated/0/${"Sample Shelf/".repeat(8)}Omnileaf`,
};

function endOf({ x, width }: { x: number; width: number }): number {
  return x + width;
}

function footOf({ y, height }: { y: number; height: number }): number {
  return y + height;
}

function middleOf({ y, height }: { y: number; height: number }): number {
  return y + height / 2;
}

function homeOf(page: Page): Locator {
  return page.getByRole("region", { name: "Home folder" });
}

function foldersOf(page: Page): Locator {
  return page.getByRole("region", { name: "Folders" });
}

function groupOf(row: Locator): Locator {
  return row.locator("xpath=ancestor::*[@data-settings-group][last()]");
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto("/settings/library");
  await expect(foldersOf(page).getByRole("listitem")).toHaveCount(
    FOLDERS.length,
  );
}

testOnlyInItsWebview("android");

test.use({
  platform: "android",
  backend: {
    ...sampleLibraryOn("android"),
    libraryFolders: () => ({ folders: [HOME, ...FOLDERS], next: null }),
  },
});

for (const { held, viewport } of TABLETS) {
  test.describe(`Settings › Library on ${held}`, { tag: "@native" }, () => {
    test.use({ viewport });

    test("gives the home folder a full row, with its hint right under it", async ({
      page,
    }) => {
      await openLibrary(page);
      const home = homeOf(page);
      const row = await boxOf(home.locator("> div").first());
      const name = await boxOf(home.getByRole("heading"));
      const path = await boxOf(home.locator("code"));

      expect(row.height).toBe(TWO_LINE_ROW);
      expect(name.y - row.y).toBe((TWO_LINE_ROW - TWO_LINES) / 2);
      expect(path.y).toBe(footOf(name));
      expect((await boxOf(home.locator("p").last())).y).toBe(footOf(row));
    });

    test("centres the home folder's icon in its two-line row", async ({
      page,
    }) => {
      await openLibrary(page);
      const row = homeOf(page).locator("> div").first();
      const icon = row.locator('[data-icon="hard-drive"]');

      await expect
        .poll(async () => middleOf(await boxOf(icon)))
        .toBe(middleOf(await boxOf(row)));
    });

    test("ends Folders with Add a folder, and starts each group one gap on", async ({
      page,
    }) => {
      await openLibrary(page);
      const home = await boxOf(homeOf(page));
      const folders = await boxOf(foldersOf(page));
      const rescans = await boxOf(
        groupOf(page.getByRole("button", { name: /^Rescan folders/ })),
      );
      const more = await boxOf(
        groupOf(page.getByRole("link", { name: /^Library tabs/ })),
      );

      expect(folders.height).toBe(
        LINE + HEADING + FOLDERS.length * TWO_LINE_ROW + ONE_LINE_ROW,
      );
      expect(folders.y - footOf(home)).toBe(GROUP_GAP);
      expect(rescans.y - footOf(folders)).toBe(GROUP_GAP);
      expect(more.y - footOf(rescans)).toBe(GROUP_GAP);
    });

    test("makes every group after the home folder as wide as its rows", async ({
      page,
    }) => {
      await openLibrary(page);
      const row = await boxOf(foldersOf(page).getByRole("listitem").first());

      for (const group of [
        foldersOf(page),
        groupOf(page.getByRole("button", { name: /^Rescan folders/ })),
        groupOf(page.getByRole("link", { name: /^Library tabs/ })),
      ]) {
        expect(await boxOf(group)).toMatchObject({
          x: row.x,
          width: row.width,
        });
      }
      expect(await sidewaysOverflow(page)).toEqual([]);
    });

    test("draws a folder's three buttons as the phone does", async ({
      page,
    }) => {
      await openLibrary(page);
      const buttons = foldersOf(page)
        .getByRole("listitem")
        .first()
        .getByRole("button");
      const muted = await tokenColour(page, "--color-muted");
      await expect(buttons).toHaveCount(3);
      const boxes = await Promise.all((await buttons.all()).map(boxOf));

      for (const button of await buttons.all()) {
        await expect(button).toHaveCSS("color", muted);
      }
      expect(boxes.map(({ width, height }) => [width, height])).toEqual(
        boxes.map(() => [ICON_BUTTON, ICON_BUTTON]),
      );
      expect(
        boxes.slice(1).map(({ x }, index) => x - (boxes[index]?.x ?? 0)),
      ).toEqual([BUTTON_STEP, BUTTON_STEP]);
    });

    test("centres a folder's icon and buttons in its two-line row", async ({
      page,
    }) => {
      await openLibrary(page);
      const folder = foldersOf(page).getByRole("listitem").first();
      const row = await boxOf(folder);

      expect(row.height).toBe(TWO_LINE_ROW);
      for (const part of [
        folder.locator('[data-icon="folder"]'),
        ...(await folder.getByRole("button").all()),
      ]) {
        await expect
          .poll(async () => middleOf(await boxOf(part)))
          .toBe(middleOf(row));
      }
    });

    test.describe("with folders whose paths take more lines", () => {
      test.use({
        backend: {
          ...sampleLibraryOn("android"),
          libraryFolders: () => ({
            folders: [DEEP_HOME, DEEP_FOLDER],
            next: null,
          }),
        },
      });

      test("keeps the home folder's icon beside its name", async ({ page }) => {
        await page.goto("/settings/library");
        const row = homeOf(page).locator("> div").first();
        const icon = row.locator('[data-icon="hard-drive"]');

        await expect
          .poll(async () => (await boxOf(row)).height)
          .toBeGreaterThan(TWO_LINE_ROW);
        expect(middleOf(await boxOf(icon))).toBe(
          middleOf(await boxOf(row.getByRole("heading"))),
        );
      });

      test("keeps a linked folder's icon and buttons beside its name", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const folder = foldersOf(page).getByRole("listitem");
        const name = folder.getByText(DEEP_FOLDER.name, { exact: true });

        await expect
          .poll(async () => (await boxOf(folder)).height)
          .toBeGreaterThan(TWO_LINE_ROW);
        const beside = await boxOf(name);
        expect(
          middleOf(await boxOf(folder.locator('[data-icon="folder"]'))),
        ).toBe(middleOf(beside));
        for (const button of await folder.getByRole("button").all()) {
          expect((await boxOf(button)).y).toBe(beside.y);
        }
      });
    });

    test("sets a folder's Reading order in Android's type, on a shadow with no line around it", async ({
      page,
    }) => {
      await openLibrary(page);
      await page
        .getByRole("button", { name: "Reading order for Sample Shelf A" })
        .click();
      const dialog = page.getByRole("dialog", { name: "Reading order" });
      await settle(dialog);
      const name = dialog.getByText("Sample Shelf A", { exact: true });

      await expect(name).toHaveCSS("font-size", "16px");
      await expect(name).toHaveCSS("line-height", "24px");
      await expect(name).toHaveCSS("letter-spacing", "0.5px");
      await expect(
        dialog.getByText(/^The starting order for new series/),
      ).toHaveCSS("line-height", "20px");
      await expect(dialog).toHaveCSS("border-top-width", "0px");
      expect(await shadowOf(dialog)).toBe(LEVEL_THREE);
    });

    test("keeps every row in reach at the largest text", async ({ page }) => {
      await openLibrary(page);
      await setTextScale(page, LARGEST_TEXT_SCALE);

      for (const row of await foldersOf(page).getByRole("listitem").all()) {
        const { x, width } = await boxOf(row);
        for (const button of await row.getByRole("button").all()) {
          const box = await boxOf(button);
          expect(box.x).toBeGreaterThanOrEqual(x);
          expect(endOf(box)).toBeLessThanOrEqual(x + width);
        }
      }
      expect(await sidewaysOverflow(page)).toEqual([]);
    });
  });
}

test.describe(
  "Settings beside its list on an Android tablet",
  { tag: "@native" },
  () => {
    test.use({ viewport: SIDEWAYS });

    test("fills the icon of the open page alone, and starts the list right under its title", async ({
      page,
    }) => {
      await openLibrary(page);
      const sections = page.getByRole("navigation", {
        name: "Settings sections",
      });
      const title = page.locator("p", { hasText: /^Settings$/ });

      for (const [name, isOpen] of [
        ["Library", true],
        ["General", false],
      ] as const) {
        const row = sections.getByRole("link", { name, exact: true });
        expect(await shownIcons(row)).toEqual([isOpen]);
      }
      await sections.getByRole("link", { name: "General" }).click();
      await expect(page).toHaveURL(/\/settings\/general$/);
      await expect
        .poll(() => shownIcons(sections.getByRole("link", { name: "General" })))
        .toEqual([true]);
      expect((await boxOf(sections)).y).toBeCloseTo(
        footOf(await boxOf(title)),
        1,
      );
      expect(
        (await boxOf(page.locator("[data-settings-group]").first())).width,
      ).toBeLessThanOrEqual(WIDEST_LIST);
    });
  },
);

/** Tells, for each icon a row shows, whether it is the filled drawing. */
async function shownIcons(row: Locator): Promise<boolean[]> {
  return row
    .locator("[data-icon]")
    .evaluateAll((icons) =>
      icons
        .filter((icon) => getComputedStyle(icon).opacity !== "0")
        .map((icon) => icon.hasAttribute("data-filled")),
    );
}

/** Tailwind writes empty ring layers before a shadow; only the drawn layers matter. */
async function shadowOf(surface: Locator): Promise<string> {
  const shadow = await surface.evaluate(
    (element) => getComputedStyle(element).boxShadow,
  );
  return shadow
    .split(/,(?![^(]*\))/)
    .map((layer) => layer.trim())
    .filter((layer) => layer !== "rgba(0, 0, 0, 0) 0px 0px 0px 0px")
    .join(", ");
}
