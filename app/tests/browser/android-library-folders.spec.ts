import type { FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  test,
  tokenColour,
} from "./fixtures.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const FOLDERS: WireFolder[] = [
  {
    id: "1",
    kind: "home",
    name: "Omnileaf",
    location: "/storage/emulated/0/Documents/Omnileaf",
    isAvailable: true,
  },
  {
    id: "2",
    kind: "linked",
    name: "Comics",
    location: "/storage/emulated/0/Comics",
    isAvailable: true,
  },
];

const ICON_BUTTON = 40;
const BUTTON_GAP = 8;
const ROW_END = 366;
const ROW_INSET = 12;
const GROUP_GAP = 8;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    libraryFolders: () => ({ folders: [...FOLDERS], next: null }),
    libraryFolderBookCount: () => 12,
  },
});

test.describe(
  "Settings › Library on an Android phone",
  { tag: "@native" },
  () => {
    test.beforeEach(({ platform }) => {
      test.skip(platform !== "android", "Android's list rows");
    });

    test("sets the home folder as a flat row, a 16px name over its path", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const section = page.getByRole("region", { name: "Home folder" });
      const name = section.getByRole("heading", { name: "Home folder" });

      await expect(section.locator("> div").first()).toHaveCSS(
        "border-top-width",
        "0px",
      );
      await expect(name).toHaveCSS("font-size", "16px");
      await expect(name).toHaveCSS("font-weight", "400");
      await expect(section.locator("code")).toHaveCSS("font-size", "14px");
    });

    test("heads Folders in the accent and runs each folder row edge to edge", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const heading = page.getByRole("heading", { name: "Folders" });
      const row = page.getByRole("listitem").filter({ hasText: "Comics" });

      await expect(heading).toHaveCSS("font-size", "14px");
      expect((await boxOf(row)).x).toBeLessThanOrEqual(1);
      await expect(row).toHaveCSS("border-top-width", "0px");
    });

    test("sets each folder row's 40px muted buttons 8px apart, level with its name", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const row = page.getByRole("listitem").filter({ hasText: "Comics" });
      const rescan = row.getByRole("button", { name: "Rescan Comics" });
      const remove = row.getByRole("button", { name: "Remove Comics" });
      const muted = await tokenColour(page, "--color-muted");

      const rowBox = await boxOf(row);
      const rescanBox = await boxOf(rescan);
      const removeBox = await boxOf(remove);

      expect([rescanBox.width, rescanBox.height]).toEqual([
        ICON_BUTTON,
        ICON_BUTTON,
      ]);
      expect(removeBox.x - (rescanBox.x + rescanBox.width)).toBe(BUTTON_GAP);
      expect(removeBox.x + removeBox.width).toBe(ROW_END);
      expect(rescanBox.y).toBe(rowBox.y + ROW_INSET);
      await expect(rescan).toHaveCSS("color", muted);
      await expect(remove).toHaveCSS("color", muted);
      await expect(row.locator('[data-icon="folder"]')).toHaveCSS(
        "color",
        muted,
      );
      expect((await boxOf(row.getByText("Comics", { exact: true }))).y).toBe(
        rowBox.y + ROW_INSET,
      );
    });

    test("leaves 8px under Add a folder before the next group's rule", async ({
      page,
    }) => {
      await page.goto("/settings/library");
      const add = page.getByRole("button", { name: "Add a folder" });
      const rescans = page
        .getByRole("button", { name: /^Rescan folders/ })
        .locator("xpath=ancestor::*[@data-settings-group][1]");

      const addBox = await boxOf(add);
      const rule = (await boxOf(rescans)).y;

      expect(rule - (addBox.y + addBox.height)).toBe(GROUP_GAP);
    });

    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations in the ${colorScheme} theme`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto("/settings/library");
        await expect(
          page.getByRole("heading", { name: "Folders" }),
        ).toBeVisible();

        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  },
);
