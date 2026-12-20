import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  fakeAppInfo,
  screenSizeOf,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const APP_STORAGE = "/data/user/0/app.omnileaf";
const LINKED_IN_DATA = "/data/local/tmp/Comics";

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "app.omnileaf",
  location: APP_STORAGE,
  isAvailable: true,
};
const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Comics",
  location: LINKED_IN_DATA,
  isAvailable: true,
};

let hasFinished = true;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("android"),
    firstLaunchFinished: () => hasFinished,
    libraryFolders: () => ({ folders: [HOME, COMICS], next: null }),
    foundLibrary: () => ({ series: 12, books: 40, lastBackupAtMs: null }),
  },
});

test.beforeEach(() => {
  hasFinished = true;
});

for (const screen of ["phone", "tablet"] as const) {
  test.describe(
    `the home folder in the app's own storage on an Android ${screen}`,
    { tag: "@native" },
    () => {
      testOnlyInItsWebview("android");
      test.beforeEach(({ page }) => {
        test.skip(
          screenSizeOf(page) !== screen,
          `an Android ${screen}'s screen`,
        );
      });

      test("reads App storage in Settings › Library, keeping a linked folder's path under /data", async ({
        page,
      }) => {
        await page.goto("/settings/library");
        const home = page.getByRole("region", { name: "Home folder" });

        await expect(
          home.getByText("App storage", { exact: true }),
        ).toBeVisible();
        await expect(home.getByText(APP_STORAGE)).toHaveCount(0);
        await expect(
          page
            .getByRole("region", { name: "Folders" })
            .getByText(LINKED_IN_DATA),
        ).toBeVisible();
      });

      test("reads App storage on A library is already here", async ({
        page,
      }) => {
        hasFinished = false;
        await page.goto("/first-launch");
        await page.getByRole("button", { name: "Get started" }).click();

        await expect(
          page.getByRole("heading", {
            level: 1,
            name: "A library is already here",
          }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("region", { name: "Home folder" })
            .getByText("App storage", { exact: true }),
        ).toBeVisible();
      });
    },
  );
}
