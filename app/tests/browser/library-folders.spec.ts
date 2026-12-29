import type { Locator, Page } from "@playwright/test";

import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import {
  accessibilityViolations,
  adding,
  boxOf,
  DEFAULT_BACKEND,
  expect,
  onPlatform,
  test,
  testOnlyInItsWebview,
  tokenColour,
} from "./fixtures.ts";

import { SCREENSHOT_MODE_SHORTCUT } from "./screenshot-mode-names.ts";

type WireFolder = Awaited<
  ReturnType<FakeBackend["libraryFolders"]>
>["folders"][number];

const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
};
const SAMPLE_COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
};
const SAMPLE_LIBRARY: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Sample Library",
  location: "/media/Sample Library",
  isAvailable: true,
};

class SampleLibrary {
  folders: WireFolder[] = [];

  reset(): void {
    this.folders = [HOME, SAMPLE_COMICS];
  }
}

const library = new SampleLibrary();

const LIBRARY_BACKEND: FakeBackend = {
  ...DEFAULT_BACKEND,
  libraryFolders: () => ({ folders: [...library.folders], next: null }),
  addLibraryFolder: adding(() => {
    library.folders.push(SAMPLE_LIBRARY);
    return {
      name: SAMPLE_LIBRARY.name,
      series: 3,
      books: 7,
      unreadableBooks: 0,
      unsupportedBooks: 0,
      unreadableFolders: 0,
    };
  }),
  removeLibraryFolder: (id) => {
    library.folders = library.folders.filter((folder) => folder.id !== id);
    return null;
  },
  libraryFolderBookCount: () => 342,
};

const UNDO_WINDOW_MS = 10_000;

test.use({ backend: LIBRARY_BACKEND });

test.beforeEach(() => {
  library.reset();
});

test("shows the home folder and the linked folders in Settings > Library", async ({
  page,
}) => {
  await page.goto("/settings/library");

  await expect(page.getByRole("region", { name: "Home folder" })).toContainText(
    "Home folder /data/Omnileaf",
  );
  await expect(
    page.getByRole("region", { name: "Folders" }).getByRole("listitem"),
  ).toHaveText(["Sample Comics /media/Sample Comics"]);
});

test("lists a folder as soon as it is added", async ({ page }) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  await expect(folders.getByRole("listitem")).toHaveCount(1);

  await folders.getByRole("button", { name: "Add a folder" }).click();

  await expect(folders.getByRole("listitem")).toHaveText([
    "Sample Comics /media/Sample Comics",
    "Sample Library /media/Sample Library",
  ]);
});

test('shows Remove as an icon with "Remove folder" as the tooltip', async ({
  page,
}) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });

  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });

  await expect(remove).toHaveText("");
  await remove.hover();
  await expect(remove).toHaveAccessibleDescription("Remove folder");
  await expect(remove).not.toHaveAttribute("title");
});

test("rings Remove when the keyboard reaches it", async ({ page }) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect(remove).toBeVisible();
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).focus();

  await page.keyboard.press("Tab");

  await expect(remove).toBeFocused();
  await expect(remove).toHaveCSS("outline-style", "solid");
});

test("removes a folder at once and offers to undo it", async ({ page }) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await expect(folders.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(
    page.getByRole("listitem").filter({ hasText: "Sample Comics removed" }),
  ).toContainText(
    "Its books left your library. Its files stay where they are.",
  );
  await expect(
    page.getByRole("heading", { level: 2, name: "Folders" }),
  ).toBeFocused();
  expect(library.folders).toContain(SAMPLE_COMICS);
});

test("brings the folder back with Undo", async ({ page }) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await page.getByRole("button", { name: "Undo" }).click();

  await expect(folders.getByRole("listitem")).toHaveCount(1);
  expect(library.folders).toContain(SAMPLE_COMICS);
});

test("keeps folder unlink Undo available after Screenshot mode turns on", async ({
  page,
}) => {
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
  const before = page.getByText("Sample Comics removed", { exact: true });
  await expect(before).toBeVisible();

  await page.keyboard.press(SCREENSHOT_MODE_SHORTCUT);

  const undo = page.getByRole("button", { name: "Undo", exact: true });
  expect(await before.count()).toBe(0);
  expect(library.folders).toContain(SAMPLE_COMICS);
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(folders.getByRole("listitem")).toHaveCount(1);
  expect(library.folders).toContain(SAMPLE_COMICS);
});

test("shares one bar and one Undo between removals in quick succession", async ({
  page,
}) => {
  library.folders = [HOME, SAMPLE_COMICS, SAMPLE_LIBRARY];
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove Sample Library" }).click();
  const bar = page.getByRole("listitem").filter({ hasText: "2 removed" });
  await expect(bar).toContainText(
    "Sample Comics and Sample Library. Their files stay where they are.",
  );
  await bar.getByRole("button", { name: "Undo" }).click();

  await expect(folders.getByRole("listitem")).toHaveCount(2);
  expect(library.folders).toHaveLength(3);
});

test("removes the folder for good once Undo lapses", async ({ page }) => {
  await page.clock.install();
  await page.goto("/settings/library");
  const folders = page.getByRole("region", { name: "Folders" });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
  await expect(folders.getByRole("listitem")).toHaveCount(0);

  await page.clock.runFor(UNDO_WINDOW_MS);

  await expect.poll(() => library.folders).not.toContain(SAMPLE_COMICS);
  await expect(folders.getByRole("listitem")).toHaveCount(0);
});

test.describe(
  "the Settings overview's folder count on a phone",
  { tag: "@native" },
  () => {
    test.skip(
      ({ isMobile, viewport }) => !isMobile || (viewport?.width ?? 0) > 600,
      "the overview and a section share the screen on wider windows",
    );
    test.beforeEach(({ platform }) => {
      test.skip(platform === "ios", "iPhone rows swipe to remove");
    });

    const LIBRARY_CHANGED = "library-changed";

    function folderCount(page: Page): Locator {
      return page.getByRole("main").getByText(/\d+ folders?\b/);
    }

    async function removeSampleComicsAndGoBack(page: Page): Promise<void> {
      library.folders = [HOME, SAMPLE_COMICS, SAMPLE_LIBRARY];
      await page.goto("/settings");
      await expect(folderCount(page)).toContainText("2 folders");
      await page
        .getByRole("main")
        .getByRole("link", { name: /^Library\b/ })
        .click();
      await page
        .getByRole("region", { name: "Folders" })
        .getByRole("button", { name: "Remove Sample Comics" })
        .click();
      await page.getByRole("link", { name: "Back to Settings" }).click();
    }

    test("leaves out a folder removed while its Undo is offered", async ({
      page,
    }) => {
      await removeSampleComicsAndGoBack(page);

      await expect(folderCount(page)).toContainText("1 folder");
      expect(library.folders).toContain(SAMPLE_COMICS);
    });

    test("counts the folder again after Undo", async ({ page }) => {
      await removeSampleComicsAndGoBack(page);
      await expect(folderCount(page)).toContainText("1 folder");

      await page.getByRole("button", { name: "Undo" }).click();

      await expect(folderCount(page)).toContainText("2 folders");
    });

    test("keeps the folder out once its removal is made for good", async ({
      page,
    }) => {
      await page.clock.install();
      await removeSampleComicsAndGoBack(page);
      await expect(folderCount(page)).toContainText("1 folder");

      await page.clock.runFor(UNDO_WINDOW_MS);

      await expect.poll(() => library.folders).not.toContain(SAMPLE_COMICS);
      await expect(folderCount(page)).toContainText("1 folder");
    });

    test("recounts when the library changes while the overview is open", async ({
      page,
    }) => {
      await page.goto("/settings");
      await expect(folderCount(page)).toContainText("1 folder");

      library.folders = [HOME, SAMPLE_COMICS, SAMPLE_LIBRARY];
      await emitFakeEvent(page, LIBRARY_CHANGED);

      await expect(folderCount(page)).toContainText("2 folders");
    });
  },
);

test.describe("on a desktop", () => {
  test.skip(({ isMobile }) => isMobile, "keyboards only");

  test("brings the folder back with Ctrl Z", async ({ page }) => {
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
    await expect(folders.getByRole("listitem")).toHaveCount(0);

    await page.keyboard.press("Control+z");

    await expect(folders.getByRole("listitem")).toHaveCount(1);
  });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the folder list has no accessibility violations in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/settings/library");
    await expect(
      page.getByRole("region", { name: "Folders" }).getByRole("listitem"),
    ).toHaveCount(1);

    const violations = await accessibilityViolations(page);

    expect(violations).toEqual([]);
  });
}

test.describe("on iOS", () => {
  testOnlyInItsWebview("ios");
  test.use({ backend: { ...LIBRARY_BACKEND, ...onPlatform("ios").backend } });

  test("sets Settings > Library on the grouped ground with its cards as cells", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    await expect(folders).toBeVisible();

    await expect(page.locator("[data-ground=grouped]")).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-grouped-ground"),
    );
    await expect(folders.locator("[data-group-plate]")).toHaveCSS(
      "background-color",
      await tokenColour(page, "--native-color-group"),
    );
  });
});

test.describe("in a narrow window", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("puts Change and Rescan on a line of their own under the home folder", async ({
    page,
  }) => {
    await page.goto("/settings/library");
    const home = page.getByRole("region", { name: "Home folder" });
    const path = await home.getByText("/data/Omnileaf").boundingBox();
    const change = await home
      .getByRole("button", { name: "Change" })
      .boundingBox();
    const rescan = await home
      .getByRole("button", { name: /^Rescan / })
      .boundingBox();

    expect(path).not.toBeNull();
    expect(change).not.toBeNull();
    expect(rescan).not.toBeNull();
    if (path !== null && change !== null && rescan !== null) {
      expect(change.y).toBeGreaterThanOrEqual(path.y + path.height);
      expect(rescan.y).toBeGreaterThanOrEqual(path.y + path.height);
    }
  });
});

const SHORT_SWIPE_PX = -80;

async function swipeAcross(target: Locator, across: number): Promise<void> {
  const box = await boxOf(target);
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = (moved: number) => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    clientX: start.x + moved,
    clientY: start.y,
  });
  await target.dispatchEvent("pointerdown", at(0));
  for (const moved of [across / 4, across / 2, across]) {
    await target.dispatchEvent("pointermove", at(moved));
  }
  await target.dispatchEvent("pointerup", at(across));
}

async function isUncovered(control: Locator): Promise<boolean> {
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return top !== null && element.contains(top);
  });
}

test.describe("a linked folder's Remove on a phone", { tag: "@native" }, () => {
  test("hides Remove behind a swipe on an iPhone and removes the folder from it", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "iPhone rows swipe");
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    const remove = folders.getByRole("button", {
      name: "Remove Sample Comics",
    });
    await expect(remove).toHaveText("Remove");
    expect(await isUncovered(remove)).toBe(false);

    await swipeAcross(
      folders.getByText("Sample Comics", { exact: true }).first(),
      SHORT_SWIPE_PX,
    );
    await expect.poll(() => isUncovered(remove)).toBe(true);
    await remove.click();

    await expect(folders.getByRole("listitem")).toHaveCount(0);
    await expect(
      page.getByRole("listitem").filter({ hasText: "Sample Comics removed" }),
    ).toContainText(
      "Its books left your library. Its files stay where they are.",
    );
  });

  test("opens the row on Remove when the keyboard reaches it on an iPhone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "ios", "iPhone rows swipe");
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    const remove = folders.getByRole("button", {
      name: "Remove Sample Comics",
    });
    await folders.getByRole("button", { name: "Rescan Sample Comics" }).focus();

    await page.keyboard.press("Tab");

    await expect(remove).toBeFocused();
    await expect.poll(() => isUncovered(remove)).toBe(true);
  });

  test("keeps Remove as an icon beside Rescan on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android rows don't swipe");
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    const remove = folders.getByRole("button", {
      name: "Remove Sample Comics",
    });

    await expect(remove).toHaveText("");
    expect(await isUncovered(remove)).toBe(true);
  });

  test("puts where a removed folder's files stay on its own line under the title on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's snackbar lines");
    await page.goto("/settings/library");
    await page
      .getByRole("region", { name: "Folders" })
      .getByRole("button", { name: "Remove Sample Comics" })
      .click();
    const bar = page
      .getByRole("listitem")
      .filter({ hasText: "Sample Comics removed" });
    const title = bar.getByText("Sample Comics removed", { exact: true });
    const body = bar.getByText(
      "Its books left your library. Its files stay where they are.",
      {
        exact: true,
      },
    );
    await expect(body).toBeVisible();

    await expect
      .poll(async () => {
        const [titleBox, bodyBox] = await Promise.all([
          boxOf(title),
          boxOf(body),
        ]);
        return [
          Math.round(bodyBox.y - (titleBox.y + titleBox.height)),
          Math.round(bodyBox.x - titleBox.x),
        ];
      })
      .toEqual([0, 0]);
  });

  test("names the removed folders and that their files stay on lines of their own, with Undo under them, on an Android phone", async ({
    page,
    platform,
  }) => {
    test.skip(platform !== "android", "Android's snackbar lines");
    library.folders = [HOME, SAMPLE_COMICS, SAMPLE_LIBRARY];
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
    await folders
      .getByRole("button", { name: "Remove Sample Library" })
      .click();
    const bar = page.getByRole("listitem").filter({ hasText: "2 removed" });
    const title = bar.getByText("2 removed", { exact: true });
    const names = bar.getByText("Sample Comics and Sample Library", {
      exact: true,
    });
    const filesStay = bar.getByText("Their files stay where they are.", {
      exact: true,
    });
    const undo = bar.getByRole("button", { name: "Undo" });
    await expect(filesStay).toBeVisible();

    await expect
      .poll(async () => {
        const [titleBox, namesBox, filesStayBox, undoBox] = await Promise.all([
          boxOf(title),
          boxOf(names),
          boxOf(filesStay),
          boxOf(undo),
        ]);
        return [
          Math.round(namesBox.y - (titleBox.y + titleBox.height)),
          Math.round(filesStayBox.y - (namesBox.y + namesBox.height)),
          undoBox.y >= filesStayBox.y + filesStayBox.height,
        ];
      })
      .toEqual([0, 0, true]);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations in the ${colorScheme} theme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("/settings/library");
      await expect(
        page.getByRole("region", { name: "Folders" }).getByRole("listitem"),
      ).toHaveCount(1);

      const violations = await accessibilityViolations(page);

      expect(violations).toEqual([]);
    });
  }
});
