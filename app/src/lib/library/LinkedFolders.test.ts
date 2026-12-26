import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FolderScanState, LibraryFolder } from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import Toasts from "#lib/notices/Toasts.svelte";
import { followCorePlatform } from "#lib/page/platform.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import { FolderAdding } from "./folder-adding.svelte";
import { LibraryFolders } from "./library-folders.svelte";
import LinkedFolders from "./LinkedFolders.svelte";
import LinkedFoldersInSettingsHarness from "./LinkedFoldersInSettingsHarness.svelte";

const COMICS: LibraryFolder = {
  id: "2" as LibraryFolder["id"],
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
};

afterEach(async () => {
  delete document.documentElement.dataset.platform;
  await clearToasts();
});

async function renderFirstLaunchList(
  platform: "ios" | "android",
  width = 390,
  linked: readonly LibraryFolder[] = [COMICS],
) {
  await page.viewport(width, 844);
  followCorePlatform(platform);
  const notices = new Notices();
  const folders = new LibraryFolders(
    () =>
      Promise.resolve({
        status: "ok",
        data: { folders: [...linked], next: null },
      }),
    () => Promise.resolve({ status: "ok", data: null }),
    () => Promise.resolve({ status: "ok", data: 0 }),
  );
  await folders.load();
  const screen = await render(LinkedFolders, {
    platform,
    folders,
    adding: new FolderAdding(
      () => Promise.resolve({ status: "ok", data: null }),
      () => notices,
    ),
    notices,
    usesStandIns: false,
    addPlacement: "below-list",
  });
  return screen.getByRole("region", { name: "Folders" });
}

test("keeps Remove as an icon on the row, with no swipe layers, in the first launch's list on an iPhone", async () => {
  const folders = await renderFirstLaunchList("ios");

  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeVisible();

  expect({
    text: remove.element().textContent.trim(),
    hasSwipeLayers: folders.element().querySelector("[data-swiped]") !== null,
  }).toEqual({ text: "", hasSwipeLayers: false });
});

test("tracks the first launch's Add a folder 0.15px on an Android phone, as a large button", async () => {
  const folders = await renderFirstLaunchList("android");
  const add = getComputedStyle(
    folders.getByRole("button", { name: "Add a folder" }).element(),
  );

  expect([add.fontSize, add.fontWeight, add.letterSpacing]).toEqual([
    "16px",
    "500",
    "0.15px",
  ]);
});

test("keeps the first launch's Add a folder tracking on an Android tablet", async () => {
  const folders = await renderFirstLaunchList("android", 820);
  const add = folders.getByRole("button", { name: "Add a folder" }).element();

  expect(getComputedStyle(add).letterSpacing).toBe("normal");
});

test("keeps No folders linked in the body ink on an Android tablet's settings", async () => {
  await page.viewport(800, 1024);
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const notices = new Notices();
  const folders = new LibraryFolders(
    () => Promise.resolve({ status: "ok", data: { folders: [], next: null } }),
    () => Promise.resolve({ status: "ok", data: null }),
    () => Promise.resolve({ status: "ok", data: 0 }),
  );
  await folders.load();
  const screen = await render(LinkedFoldersInSettingsHarness, {
    platform: "android",
    folders,
    adding: new FolderAdding(
      () => Promise.resolve({ status: "ok", data: null }),
      () => notices,
    ),
    notices,
    usesStandIns: false,
    addPlacement: "card",
  });
  const none = screen.getByText(
    "No folders linked. Add one to fill your library.",
  );
  await expect.element(none).toBeVisible();

  const style = getComputedStyle(none.element());

  expect([style.fontSize, style.color]).toEqual([
    "16px",
    resolvedColour("--color-foreground", "color"),
  ]);
  delete document.documentElement.dataset.theme;
});

const MANGA: LibraryFolder = {
  ...COMICS,
  id: "3" as LibraryFolder["id"],
  name: "Sample Manga",
  location: "/media/Sample Manga",
};

test("keeps the removed-folders notice's names and note in one line on an Android tablet's settings", async () => {
  await page.viewport(800, 1024);
  followCorePlatform("android");
  const notices = new Notices();
  const folders = new LibraryFolders(
    () =>
      Promise.resolve({
        status: "ok",
        data: { folders: [COMICS, MANGA], next: null },
      }),
    () => Promise.resolve({ status: "ok", data: null }),
    () => Promise.resolve({ status: "ok", data: 0 }),
  );
  await folders.load();
  const screen = await render(LinkedFoldersInSettingsHarness, {
    platform: "android",
    folders,
    adding: new FolderAdding(
      () => Promise.resolve({ status: "ok", data: null }),
      () => notices,
    ),
    notices,
    usesStandIns: false,
    addPlacement: "below-list",
  });
  const removeManga = screen.getByRole("button", {
    name: "Remove Sample Manga",
  });
  await expect.element(removeManga).toBeVisible();

  await screen.getByRole("button", { name: "Remove Sample Comics" }).click();
  await removeManga.click();

  await expect
    .poll(() => {
      const offer = notices.undoOffer;
      return { title: offer?.title, body: offer?.body, detail: offer?.detail };
    })
    .toEqual({
      title: "2 removed",
      body: "Sample Comics and Sample Manga. Their files stay where they are.",
      detail: undefined,
    });
});

test("rules an Android phone's first launch folders across the top of the lower row, so each row keeps its height", async () => {
  const folders = await renderFirstLaunchList("android", 390, [COMICS, MANGA]);
  const [first, second] = folders.getByRole("listitem").elements();
  if (first === undefined || second === undefined) {
    throw new Error("both folders should be listed");
  }
  const rule = getComputedStyle(second, "::before");

  expect({
    heights: [
      first.getBoundingClientRect().height,
      second.getBoundingClientRect().height,
    ],
    firstBottomBorder: getComputedStyle(first).borderBottomWidth,
    rule: [
      rule.position,
      rule.top,
      rule.width,
      rule.borderTopWidth,
      rule.borderTopColor,
    ],
  }).toEqual({
    heights: [
      second.getBoundingClientRect().height,
      second.getBoundingClientRect().height,
    ],
    firstBottomBorder: "0px",
    rule: [
      "absolute",
      "0px",
      `${String(second.clientWidth)}px`,
      "1px",
      resolvedColour("--color-border", "color"),
    ],
  });
});

test("keeps the first launch's folder rule a border on an Android tablet", async () => {
  const folders = await renderFirstLaunchList("android", 820, [COMICS, MANGA]);
  const [first] = folders.getByRole("listitem").elements();

  expect(first && getComputedStyle(first).borderBottomWidth).toBe("1px");
});

test("puts a removed folder back from its own Undo while a newer change waits, and never removes it for good", async () => {
  await page.viewport(390, 844);
  document.documentElement.dataset.platform = "android";
  followCorePlatform("android");
  const removedForGood: string[] = [];
  const undone: string[] = [];
  const notices = new Notices(undefined, "toasts", true);
  const folders = new LibraryFolders(
    () =>
      Promise.resolve({
        status: "ok",
        data: { folders: [COMICS, MANGA], next: null },
      }),
    (id) => {
      removedForGood.push(id);
      return Promise.resolve({ status: "ok", data: null });
    },
    () => Promise.resolve({ status: "ok", data: 0 }),
  );
  await folders.load();
  await render(Toasts, { notices, platform: "android", theme: "light" });
  const exit = Promise.withResolvers<undefined>();
  notices.waitForExits(() => exit.promise);
  const screen = await render(LinkedFolders, {
    platform: "android",
    folders,
    adding: new FolderAdding(
      () => Promise.resolve({ status: "ok", data: null }),
      () => notices,
    ),
    notices,
    usesStandIns: false,
    addPlacement: "below-list",
  });
  const change = (title: string): void => {
    notices.offerUndo({ title, undo: () => undone.push(title) });
  };
  change("Change 1");
  await screen.getByRole("button", { name: "Remove Sample Comics" }).click();
  change("Change 3");
  exit.resolve(undefined);
  const removal = page
    .getByRole("listitem")
    .filter({ hasText: "Sample Comics removed" });
  await expect.element(removal).toBeVisible();

  const undo = removal.getByRole("button", { name: "Undo" }).element();
  if (!(undo instanceof HTMLElement)) {
    throw new Error("the notice has no Undo button");
  }
  undo.click();

  await expect
    .element(screen.getByRole("button", { name: "Remove Sample Comics" }))
    .toBeVisible();
  expect({ removedForGood, undone }).toEqual({
    removedForGood: [],
    undone: [],
  });
});

type ImportStep = Extract<
  FolderScanState["task"],
  { kind: "importing" }
>["step"];

function importing(
  scan: number,
  name: string,
  step: ImportStep,
  revision = 1,
  folder: LibraryFolder["id"] | null = null,
): FolderScanState {
  return {
    scan: scan as FolderScanState["scan"],
    revision,
    task: {
      kind: "importing",
      beingAdded: { name, location: `Internal storage › ${name}` },
      folder,
      step,
    },
  };
}

const COUNTING: ImportStep = {
  kind: "running",
  count: { stage: "finding", found: 4 },
};

async function renderImports(linked: () => readonly LibraryFolder[]) {
  await page.viewport(390, 844);
  followCorePlatform("android");
  const notices = new Notices();
  const folders = new LibraryFolders(
    () =>
      Promise.resolve({
        status: "ok",
        data: { folders: [...linked()], next: null },
      }),
    () => Promise.resolve({ status: "ok", data: null }),
    () => Promise.resolve({ status: "ok", data: 0 }),
  );
  await folders.load();
  const adding = new FolderAdding(
    () => Promise.resolve({ status: "ok", data: null }),
    () => notices,
  );
  adding.follow(importing(1, "Sample Comics", COUNTING));
  adding.follow(importing(2, "Sample Manga", { kind: "queued" }));
  const screen = await render(LinkedFolders, {
    platform: "android",
    folders,
    adding,
    notices,
    usesStandIns: false,
    addPlacement: "below-list",
  });
  return {
    adding,
    folders,
    list: screen.getByRole("region", { name: "Folders" }),
  };
}

test("lists two folders being imported with their own counts, keeps Add a folder on, and keeps both counts out of live regions on an Android phone", async () => {
  const { list } = await renderImports(() => []);
  const [comics, manga] = list.getByRole("listitem").elements();
  const live = [
    ...document.querySelectorAll("[role=status], [role=alert], [aria-live]"),
  ].map((region) => region.textContent);

  await expect
    .element(list.getByRole("button", { name: "Add a folder" }))
    .toBeEnabled();
  expect({
    comics: comics?.textContent,
    manga: manga?.textContent,
    removes: list.getByRole("button", { name: /^Remove / }).elements().length,
    liveCounts: live.filter((text) => /Counting|Waiting/.test(text)),
  }).toEqual({
    comics: expect.stringContaining("Counting… 4 so far") as string,
    manga: expect.stringContaining("Waiting to count") as string,
    removes: 2,
    liveCounts: [],
  });
});

test("moves focus to the folder's own row when the import whose Remove had focus is filed", async () => {
  const IMPORTED: LibraryFolder = { ...COMICS, id: "7" as LibraryFolder["id"] };
  let linked: readonly LibraryFolder[] = [];
  const { adding, folders, list } = await renderImports(() => linked);
  list.getByRole("button", { name: "Remove Sample Comics" }).element().focus();

  linked = [IMPORTED];
  await folders.load();
  adding.follow(
    importing(
      1,
      "Sample Comics",
      {
        kind: "finished",
        result: {
          name: "Sample Comics",
          series: 1,
          books: 3,
          unreadableBooks: 0,
          unsupportedBooks: 0,
          unreadableFolders: 0,
        },
      },
      2,
      IMPORTED.id,
    ),
  );

  await expect.poll(() => document.activeElement?.tagName).toBe("LI");
  expect(document.activeElement?.textContent).toContain("Sample Comics");
});

test("moves focus to the Folders heading when the import whose Remove had focus fails", async () => {
  const { adding, list } = await renderImports(() => []);
  list.getByRole("button", { name: "Remove Sample Manga" }).element().focus();

  adding.follow(
    importing(
      2,
      "Sample Manga",
      { kind: "failed", failure: "folderUnreadable" },
      2,
    ),
  );

  await expect
    .poll(() => document.activeElement)
    .toBe(list.getByRole("heading", { name: "Folders" }).element());
});

for (const task of [
  {
    kind: "adding",
    startedBy: "page",
    beingAdded: { name: "Manga", location: "SD card › Manga" },
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  },
  {
    kind: "importing",
    beingAdded: { name: "Manga", location: "SD card › Manga" },
    folder: null,
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  },
] as const satisfies readonly FolderScanState["task"][]) {
  test(`says no folder is linked only once nothing is being counted, in Android's settings (${task.kind})`, async () => {
    await page.viewport(390, 844);
    followCorePlatform("android");
    const notices = new Notices();
    const folders = new LibraryFolders(
      () =>
        Promise.resolve({ status: "ok", data: { folders: [], next: null } }),
      () => Promise.resolve({ status: "ok", data: null }),
      () => Promise.resolve({ status: "ok", data: 0 }),
    );
    await folders.load();
    const adding = new FolderAdding(
      () => Promise.resolve({ status: "ok", data: null }),
      () => notices,
    );
    adding.follow({
      scan: 1 as FolderScanState["scan"],
      revision: 1,
      task,
    });
    const screen = await render(LinkedFoldersInSettingsHarness, {
      platform: "android",
      folders,
      adding,
      notices,
      usesStandIns: false,
      addPlacement: "card",
    });

    await expect.element(screen.getByText(/Counting… 38 so far/)).toBeVisible();
    expect(
      document.body.textContent.includes(
        "No folders linked. Add one to fill your library.",
      ),
    ).toBe(false);
  });
}
