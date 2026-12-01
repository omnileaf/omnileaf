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

const LONG_FOLDER_NAME = "A long folder of comics and manga ".repeat(4).trim();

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

function rowsHoldingTheirText(page: Page): Promise<string[]> {
  return page
    .getByRole("list", { name: "Permissions" })
    .getByRole("listitem")
    .evaluateAll((items) =>
      items
        .filter((item) => {
          const row = item.getBoundingClientRect();
          return [...item.querySelectorAll("span")].some((part) => {
            const box = part.getBoundingClientRect();
            return (
              box.width > 0 &&
              (box.left < row.left - 0.5 ||
                box.right > row.right + 0.5 ||
                box.bottom > row.bottom + 0.5 ||
                part.scrollWidth > part.clientWidth + 1)
            );
          });
        })
        .map((item) => item.textContent.trim()),
    );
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

  test("counts the folders without naming them", async ({ page }) => {
    await openPermissions(page);

    await expect(rows(page).first()).toHaveText("Folders 2 folders Allowed");
  });

  test("ends with Open Android settings, in a list of its own", async ({
    page,
  }) => {
    await openPermissions(page);
    const settingsRows = rows(page).filter({
      hasText: "Open Android settings",
    });

    await expect(
      page.getByRole("main").getByRole("listitem").last(),
    ).toContainText("Open Android settings");
    await expect(settingsRows).toHaveCount(0);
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
        "Folders No folder linked Not asked yet",
      );
    });
  });
}

test.describe("with three folders of long names and the largest text", () => {
  test.use({ backend: backendOn("android", LONG_NAMED_FOLDERS) });

  test.beforeEach(async ({ page }) => {
    await setTextScale(page, LARGEST_TEXT_SCALE);
  });

  test("counts them without a name, and every row fits", async ({ page }) => {
    await openPermissions(page);

    await expect(rows(page).first()).toHaveText("Folders 3 folders Allowed");
    await expect(page.getByText("A long folder")).toHaveCount(0);
    expect(await sidewaysOverflow(page, "body")).toEqual([]);
    expect(await rowsHoldingTheirText(page)).toEqual([]);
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
