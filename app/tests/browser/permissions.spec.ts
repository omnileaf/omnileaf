import type { Page } from "@playwright/test";

import type { LibraryFolder, Platform } from "../../src/lib/ipc/bindings.ts";
import { CommandFailure, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { LONG_FOLDER_NAME } from "./long-folders.ts";
import { overlaps, textClippedUnmarked } from "./text-fit.ts";

function linkedFolders(
  folders: readonly { name: string; location: string }[],
): LibraryFolder[] {
  return folders.map(
    ({ name, location }, index) =>
      ({
        id: String(index + 1),
        kind: "linked",
        name,
        location,
        isAvailable: true,
      }) as LibraryFolder,
  );
}

const LINKED_FOLDERS = linkedFolders([
  { name: "Comics", location: "/storage/emulated/0/Comics" },
  { name: "Manga", location: "/storage/1234-5678/Manga" },
]);

const LONG_NAMED_FOLDERS = linkedFolders(
  ["a", "b", "c"].map((letter) => ({
    name: `${letter} ${LONG_FOLDER_NAME}`,
    location: `/storage/emulated/0/${letter}`,
  })),
);

let settingsOpened = 0;

function backendOn(
  platform: Platform,
  folders: readonly LibraryFolder[] = LINKED_FOLDERS,
): FakeBackend {
  return {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo(platform),
    libraryFolders: () => ({ folders: [...folders], next: null }),
    openSystemSettings: () => {
      settingsOpened += 1;
      return null;
    },
  };
}

async function openPermissions(page: Page): Promise<void> {
  await page.goto("/settings/privacy/permissions");
  await expect(
    page.getByRole("heading", { level: 1, name: "Permissions" }),
  ).toBeVisible();
}

function rows(page: Page) {
  return page.getByRole("list", { name: "Permissions" }).getByRole("listitem");
}

test.beforeEach(() => {
  settingsOpened = 0;
});

test.describe("on Windows with folders linked", () => {
  test.use({ backend: backendOn("windows") });

  test("Privacy and security says folders are allowed and nothing else asked", async ({
    page,
  }) => {
    await page.goto("/settings/privacy");

    await expect(
      page.getByRole("main").getByRole("link", { name: /^Permissions/ }),
    ).toHaveAccessibleName(
      "Permissions Folders allowed; nothing else asked yet",
    );
  });

  test("lists each permission, what it's for and its state", async ({
    page,
  }) => {
    await openPermissions(page);

    await expect(rows(page)).toHaveText([
      "Folders 2 folders Allowed",
      "Notifications For finished downloads. Not asked yet",
      "Local network To find your own server. Not asked yet",
      "Camera To scan a pairing code. Not asked yet",
      "Open Windows Settings",
    ]);
  });

  test("introduces them in one short line", async ({ page }) => {
    await openPermissions(page);

    await expect(
      page.getByText("Omnileaf asks only when a feature needs it.", {
        exact: true,
      }),
    ).toBeVisible();
  });

  test("its last row opens Windows Settings", async ({ page }) => {
    await openPermissions(page);

    await page.getByRole("button", { name: /^Open Windows Settings/ }).click();

    await expect.poll(() => settingsOpened).toBe(1);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in ${colorScheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await openPermissions(page);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});

test.describe("when the settings can't be opened", () => {
  test.use({
    backend: {
      ...backendOn("windows"),
      openSystemSettings: () => {
        throw new CommandFailure({
          code: "systemSettingsUnavailable",
          message: "the system's settings could not be opened",
        });
      },
    },
  });

  test("says the settings couldn't be opened", async ({ page }) => {
    await openPermissions(page);

    await page.getByRole("button", { name: /^Open Windows Settings/ }).click();

    await expect(
      page.getByText("Couldn’t open the system’s settings. Try again."),
    ).toBeVisible();
  });
});

test.describe("on Android", () => {
  test.use({ backend: backendOn("android") });

  test("shows folders and notifications in Privacy permissions", async ({
    page,
  }) => {
    await page.goto("/settings/privacy");
    const permissions = page
      .getByRole("main")
      .getByRole("link", { name: /^Permissions/ });
    await expect(permissions).toHaveAccessibleName(
      "Permissions Folders allowed; nothing else asked yet",
    );
    await permissions.click();

    await expect(rows(page)).toHaveText([
      "Folders 2 folders Allowed",
      "Notifications For backups and finished downloads. Not asked yet",
    ]);
    await expect(page.getByText("Comics", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Manga", { exact: true })).toHaveCount(0);
  });

  test("opens Android settings from its own list", async ({ page }) => {
    await openPermissions(page);
    const settings = page.getByRole("button", {
      name: "Open Android settings",
    });

    await expect(
      page.getByRole("main").getByRole("listitem").last(),
    ).toContainText("Open Android settings");
    await expect(rows(page).getByRole("button")).toHaveCount(0);
    await settings.click();

    await expect.poll(() => settingsOpened).toBe(1);
  });
});

test.describe("on an Android phone", () => {
  test.use({
    backend: backendOn("android"),
    viewport: { width: 390, height: 844 },
  });

  test("sets Open Android settings in the row title's type, 16px with 0.5px tracking", async ({
    page,
  }) => {
    await openPermissions(page);
    const label = page
      .getByRole("button", { name: "Open Android settings" })
      .getByText("Open Android settings", { exact: true });

    await expect(label).toHaveCSS("font-size", "16px");
    await expect(label).toHaveCSS("letter-spacing", "0.5px");
  });
});

test.describe("on Android with update checks", () => {
  test.use({
    backend: {
      ...backendOn("android"),
      appInfo: () => ({ ...fakeAppInfo("android"), checksForUpdates: true }),
      updateNotices: () => ({ isOn: true, canShow: true }),
      notificationAccess: () => "allowed" as const,
    },
  });

  test("shows the Android notification state and what it covers", async ({
    page,
  }) => {
    await openPermissions(page);

    await expect(rows(page)).toHaveText([
      "Folders 2 folders Allowed",
      "Notifications For updates, backups and finished downloads. Allowed",
    ]);
  });
});

for (const platform of ["windows", "android"] as const) {
  test.describe(`before any folder is linked on ${platform}`, () => {
    test.use({ backend: backendOn(platform, []) });

    test("says none is linked and that nothing has been asked", async ({
      page,
    }) => {
      await openPermissions(page);

      await expect(rows(page).first()).toHaveText(
        "Folders No folders linked Not asked yet",
      );
    });
  });
}

test.describe("when the folders can't be read", () => {
  test.use({
    backend: {
      ...backendOn("android"),
      libraryFolders: () => {
        throw new CommandFailure({
          code: "internal",
          message: "the folders could not be read",
        });
      },
    },
  });

  test("leaves the Folders row with no line under it and no status", async ({
    page,
  }) => {
    await openPermissions(page);

    await expect(rows(page).first()).toHaveText("Folders");
  });
});

test.describe("with three folders of long names and the largest text", () => {
  test.use({ backend: backendOn("android", LONG_NAMED_FOLDERS) });

  test.beforeEach(async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
  });

  test("counts them without a name, and every row fits", async ({ page }) => {
    await openPermissions(page);

    await expect(rows(page).first()).toHaveText("Folders 3 folders Allowed");
    await expect(page.getByText(LONG_FOLDER_NAME)).toHaveCount(0);
    expect(await sidewaysOverflow(page, "body")).toEqual([]);
    expect(await textClippedUnmarked(page)).toEqual([]);
    expect(await overlaps(page)).toEqual([]);
  });
});

test.describe("on Linux", () => {
  test.use({ backend: backendOn("linux") });

  test("leaves out a settings row, as Linux has no one settings app", async ({
    page,
  }) => {
    await openPermissions(page);

    await expect(rows(page)).toHaveCount(4);
  });
});

test.describe("on macOS", () => {
  testOnlyInItsWebview("macos");
  test.use({ backend: backendOn("macos") });

  test("its last row opens System Settings", async ({ page }) => {
    await openPermissions(page);

    await page.getByRole("button", { name: /^Open System Settings/ }).click();

    await expect.poll(() => settingsOpened).toBe(1);
  });
});
