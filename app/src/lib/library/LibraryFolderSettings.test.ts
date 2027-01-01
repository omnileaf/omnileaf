import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import {
  type ChosenHomeFolder,
  commands,
  type FileChanges,
  type HomeChoice,
  type Platform,
  type LibraryFolder,
  type RescanOutcome,
} from "#lib/ipc/bindings.ts";
import { Notices } from "#lib/notices/notices.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import {
  swipeAcross,
  touchedAt,
} from "../../../tests/components/row-swipe-finger";
import Toasts from "#lib/notices/Toasts.svelte";

import { clearToasts } from "../../../tests/components/clear-toasts";
import { FakeScanSource } from "../../../tests/components/fake-scan-source";
import {
  forgetStandIns,
  keepStandIns,
} from "../../../tests/components/kept-stand-ins";
import { resolvedColour } from "../../../tests/components/resolved-colour";

import type { AddFolder } from "./add-folder";
import { FolderRemovals } from "./folder-removals.ts";
import type { HomeCommands } from "./home-folder-change.svelte";
import LibraryFolderSettingsHarness from "./LibraryFolderSettingsHarness.svelte";
import type { RescanFolder } from "./rescan-folder";
import type { RemoveFolderBooks } from "./rescans.svelte";
import type { ScanReport } from "#lib/ipc/fake-folder-scans.ts";

const ANDROID_TABLET_WIDTH = 800;

type RemoveFolder = typeof commands.removeLibraryFolder;
type CountFolderBooks = typeof commands.libraryFolderBookCount;
type FolderId = Parameters<RemoveFolder>[0];

type WireFolder = Omit<LibraryFolder, "id"> & { readonly id: string };

const ANDROID_TABLET = { width: 820, height: 1180 } as const;
const HOME: WireFolder = {
  id: "1",
  kind: "home",
  name: "Omnileaf",
  location: "/data/Omnileaf",
  isAvailable: true,
};
const COMICS: WireFolder = {
  id: "2",
  kind: "linked",
  name: "Sample Comics",
  location: "/media/Sample Comics",
  isAvailable: true,
};
const MANGA: WireFolder = {
  id: "3",
  kind: "linked",
  name: "Sample Manga",
  location: "/media/Sample Manga",
  isAvailable: true,
};

const NOTHING_PICKED: AddFolder = () =>
  Promise.resolve({ status: "ok", data: null });
const NOTHING_REMOVED: RemoveFolder = () =>
  Promise.resolve({ status: "ok", data: null });
const BOOKS_IN_COMICS = 342;
const COUNTED: CountFolderBooks = () =>
  Promise.resolve({ status: "ok", data: BOOKS_IN_COMICS });
const NO_CHANGES: FileChanges = {
  added: 0,
  updated: 0,
  moved: 0,
  removed: 0,
  unreadableBooks: 0,
  unsupportedBooks: 0,
  unreadableFolders: 0,
};

const CHOSEN_HOME = "/media/Sample Library";
const FOUND_SERIES = 212;
const FOUND_BOOKS = 38;

class HomeCommandsAsked {
  uses = 0;
  moves = 0;
  failsToAct = false;
  readonly #chosen: (ChosenHomeFolder | null)[];

  constructor(...choices: (HomeChoice | null)[]) {
    this.#chosen = choices.map((choice) =>
      choice === null ? null : { location: CHOSEN_HOME, choice },
    );
  }

  readonly commands: HomeCommands = {
    choose: () =>
      Promise.resolve({ status: "ok", data: this.#chosen.shift() ?? null }),
    use: () => {
      this.uses += 1;
      return Promise.resolve(this.#acted());
    },
    move: () => {
      this.moves += 1;
      const acted = this.#acted();
      return Promise.resolve(
        acted.status === "ok"
          ? { status: "ok", data: { kind: "restarting" } }
          : acted,
      );
    },
  };

  #acted(): Awaited<ReturnType<HomeCommands["use"]>> {
    return this.failsToAct
      ? {
          status: "error",
          error: { code: "internal", message: "the folder went away" },
        }
      : { status: "ok", data: null };
  }
}

const FOUND_CHOICE: HomeChoice = {
  kind: "found",
  library: { series: FOUND_SERIES, books: FOUND_BOOKS, lastBackupAtMs: null },
};

const scanSource = new FakeScanSource();

beforeEach(() => {
  scanSource.clear();
  keepStandIns({
    folders: [
      { name: "Sample Comics", number: 3 },
      { name: "media", number: 1 },
      { name: "Sample Library", number: 4 },
      { name: "Omnileaf", number: 2 },
      { name: "data", number: 5 },
      { name: "Sample Manga", number: 6 },
    ],
  });
});

function rescanning(outcome: RescanOutcome): RescanFolder {
  return scanSource.rescanning((id) =>
    Promise.resolve({ id, name: "", outcome }),
  );
}

const NOTHING_CHANGED = rescanning({ kind: "rescanned", ...NO_CHANGES });
const FOUND_EMPTY = rescanning({ kind: "foundEmpty" });
const BOOKS_REMOVED: RemoveFolderBooks = () =>
  Promise.resolve({ status: "ok", data: { kind: "removed", books: 3 } });

class PendingRescan {
  report: ScanReport = () => Promise.resolve();
  finish: (outcome: RescanOutcome) => void = () => undefined;

  readonly rescanFolder: RescanFolder = scanSource.rescanning((id, report) => {
    this.report = report;
    return new Promise((resolve) => {
      this.finish = (outcome) => {
        resolve({ id, name: "", outcome });
      };
    });
  });
}

afterEach(async () => {
  forgetStandIns();
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  await clearToasts();
  await new Promise((resolve) => setTimeout(resolve));
  clearMocks();
});

function serveFolders(
  folders: readonly WireFolder[],
  showFolder?: (id: unknown) => unknown,
): void {
  mockIPC((command, payload) => {
    if (
      command === "show_library_folder_in_file_manager" &&
      showFolder !== undefined
    ) {
      return showFolder(Reflect.get(payload ?? {}, "id"));
    }
    if (command !== "library_folders") {
      throw new Error(`the test serves no command \`${command}\``);
    }
    const after: unknown = Reflect.get(payload ?? {}, "after");
    const index = typeof after === "string" ? Number(after) : 0;
    return {
      folders: folders.slice(index, index + 1),
      next: index + 1 < folders.length ? String(index + 1) : null,
    };
  });
}

function removingFrom(library: WireFolder[]): {
  removeFolder: RemoveFolder;
  removed: FolderId[];
} {
  const removed: FolderId[] = [];
  return {
    removed,
    removeFolder: (id) => {
      removed.push(id);
      library.splice(
        library.findIndex((folder) => folder.id === id),
        1,
      );
      return Promise.resolve({ status: "ok", data: null });
    },
  };
}

function rescanReport(region: Locator): Locator {
  return region.getByRole("status").filter({ hasText: COMICS.name });
}

function linesOf(report: Locator): (string | null)[] {
  return report
    .getByRole("paragraph")
    .elements()
    .map((line) => line.textContent);
}

async function renderSettings({
  addFolder = NOTHING_PICKED,
  removeFolder = NOTHING_REMOVED,
  rescanFolder = NOTHING_CHANGED,
  countFolderBooks = COUNTED,
  removeFolderBooks = BOOKS_REMOVED,
  homeCommands = new HomeCommandsAsked().commands,
  platform = "linux",
  removals = new FolderRemovals(),
}: {
  addFolder?: AddFolder;
  removeFolder?: RemoveFolder;
  rescanFolder?: RescanFolder;
  countFolderBooks?: CountFolderBooks;
  removeFolderBooks?: RemoveFolderBooks;
  homeCommands?: HomeCommands;
  platform?: Platform;
  removals?: FolderRemovals;
} = {}) {
  const notices = new Notices();
  const screen = await render(LibraryFolderSettingsHarness, {
    removals,
    listFolders: commands.libraryFolders,
    removeFolder,
    countFolderBooks,
    addFolder,
    rescanFolder,
    removeFolderBooks,
    folderScans: scanSource,
    homeCommands,
    notices,
    usesStandIns: false,
    platform,
  });
  await render(Toasts, { notices, platform: "linux", theme: "light" });
  return {
    screen,
    notices,
    toasts: page.getByRole("region", { name: "Notifications F6" }),
    home: screen.getByRole("region", { name: "Home folder" }),
    folders: screen.getByRole("region", { name: "Folders" }),
    dialog: screen.getByRole("alertdialog"),
  };
}

test("shows the home folder apart from the linked folders", async () => {
  serveFolders([HOME, COMICS]);

  const { home, folders } = await renderSettings();

  await expect
    .element(home.getByRole("heading", { name: "Home folder" }))
    .toBeVisible();
  await expect.element(home.getByText("/data/Omnileaf")).toBeVisible();
  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Comics /media/Sample Comics");
});

test("masks loaded folders while a new folder listing is still pending", async () => {
  const listing = { folders: [HOME, COMICS], next: null };
  const pending = Promise.withResolvers<typeof listing>();
  let isFirst = true;
  mockIPC((command) => {
    if (command !== "library_folders") {
      throw new Error(`the test serves no command \`${command}\``);
    }
    if (isFirst) {
      isFirst = false;
      return listing;
    }
    return pending.promise;
  });
  const { screen, folders } = await renderSettings();
  await expect
    .element(folders.getByText(COMICS.name, { exact: true }))
    .toBeVisible();

  await screen.rerender({ usesStandIns: true });

  expect(folders.getByText(COMICS.name, { exact: true }).query()).toBeNull();
  expect(
    folders.getByText(COMICS.location, { exact: true }).query(),
  ).toBeNull();
  await expect
    .element(folders.getByText("Folder 03", { exact: true }))
    .toBeVisible();
  pending.resolve(listing);
});

test("masks the path in the confirmation for a found home folder", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(FOUND_CHOICE);
  const { screen, home, dialog } = await renderSettings({
    homeCommands: asked.commands,
  });
  await home.getByRole("button", { name: "Change", exact: true }).click();
  await expect.element(dialog.getByText(CHOSEN_HOME)).toBeVisible();

  await screen.rerender({ usesStandIns: true });

  expect(dialog.getByText(CHOSEN_HOME).query()).toBeNull();
  await expect.element(dialog.getByText("/Folder 01/Folder 04")).toBeVisible();
  await dialog.getByRole("button", { name: "Use this library" }).click();
  expect(asked.uses).toBe(1);
});

test("masks a remove-books dialog and a notice from a removal already in progress", async () => {
  serveFolders([HOME, COMICS]);
  const pending =
    Promise.withResolvers<Awaited<ReturnType<RemoveFolderBooks>>>();
  const { screen, folders, dialog, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: () => pending.promise,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();
  await expect
    .element(dialog.getByText(COMICS.location, { exact: false }))
    .toBeVisible();

  await screen.rerender({ usesStandIns: true });

  expect(
    dialog.getByText(COMICS.location, { exact: false }).query(),
  ).toBeNull();
  await dialog.getByRole("button", { name: "Remove 342 books" }).click();
  pending.resolve({ status: "ok", data: { kind: "removed", books: 3 } });
  await expect
    .element(toasts.getByText("Removed 3 books of Folder 03", { exact: true }))
    .toBeVisible();
});

test("masks a rescan already in progress and its report", async () => {
  serveFolders([HOME, COMICS]);
  const pending = new PendingRescan();
  const { screen, folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await pending.report({ stage: "reading", scanned: 3, total: 7 });
  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Checking Sample Comics for changes");

  await screen.rerender({ usesStandIns: true });

  expect(folders.getByText(/Checking Sample Comics/).query()).toBeNull();
  await expect
    .element(
      folders.getByText("Checking Folder 03 for changes", { exact: true }),
    )
    .toBeVisible();
  pending.finish({ kind: "rescanned", ...NO_CHANGES });
  await expect
    .element(folders.getByText(/^Folder 03 is up to date/))
    .toBeVisible();
});

test("masks an unlink failure that arrives after the mode is enabled", async () => {
  serveFolders([HOME, COMICS]);
  const asked = Promise.withResolvers<FolderId>();
  const pending = Promise.withResolvers<Awaited<ReturnType<RemoveFolder>>>();
  const { screen, folders, toasts } = await renderSettings({
    removeFolder: (id) => {
      asked.resolve(id);
      return pending.promise;
    },
  });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await screen.rerender({ usesStandIns: true });
  await toasts.getByRole("button", { name: "Dismiss", exact: true }).click();
  expect(await asked.promise).toBe(COMICS.id);
  pending.resolve({
    status: "error",
    error: { code: "internal", message: "Unlink failed" },
  });

  await expect
    .element(folders.getByRole("alert").getByText(/^Couldn’t remove Folder 03/))
    .toBeVisible();
});

test("says on iOS that the library stays inside the app, and where Files shows it", async () => {
  serveFolders([HOME, COMICS]);

  const { home } = await renderSettings({ platform: "ios" });

  await expect
    .element(
      home.getByText(
        "The library stays inside the app. Backups and books you add are in Files › On My iPad › Omnileaf.",
      ),
    )
    .toBeVisible();
});

test("shows the home folder's path in monospace", async () => {
  serveFolders([HOME, COMICS]);

  const { home } = await renderSettings();

  const path = home.getByText("/data/Omnileaf");
  await expect.element(path).toBeVisible();
  expect(path.element().tagName).toBe("CODE");
});

test("reads every page of folders", async () => {
  serveFolders([HOME, COMICS, MANGA]);

  const { folders } = await renderSettings();

  await expect.element(folders.getByText("Sample Manga")).toBeVisible();
  expect(folders.getByRole("listitem").elements()).toHaveLength(2);
});

test("lists a folder once it is added", async () => {
  const library = [HOME];
  serveFolders(library);
  const { folders } = await renderSettings({
    addFolder: scanSource.adding(() => {
      library.push(COMICS);
      return Promise.resolve({
        name: COMICS.name,
        series: 3,
        books: 7,
        unreadableBooks: 0,
        unsupportedBooks: 0,
        unreadableFolders: 0,
      });
    }),
  });

  await folders.getByRole("button", { name: "Add a folder" }).click();

  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Comics /media/Sample Comics");
});

test("lists a folder that was saved before its scan failed", async () => {
  const library = [HOME];
  serveFolders(library);
  const { folders } = await renderSettings({
    addFolder: scanSource.adding(() => {
      library.push(COMICS);
      return Promise.resolve("internal");
    }),
  });

  await folders.getByRole("button", { name: "Add a folder" }).click();

  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Comics /media/Sample Comics");
});

test("says when the folders couldn't be loaded", async () => {
  const screen = await render(LibraryFolderSettingsHarness, {
    removals: new FolderRemovals(),
    listFolders: () =>
      Promise.resolve({
        status: "error",
        error: { code: "internal", message: "from the backend" },
      }),
    removeFolder: NOTHING_REMOVED,
    countFolderBooks: COUNTED,
    addFolder: NOTHING_PICKED,
    rescanFolder: NOTHING_CHANGED,
    removeFolderBooks: BOOKS_REMOVED,
    folderScans: scanSource,
    homeCommands: new HomeCommandsAsked().commands,
    notices: new Notices(),
    usesStandIns: false,
    platform: "linux",
  });

  await expect
    .element(screen.getByText("Couldn’t load your folders. Try again later."))
    .toBeVisible();
});

test("titles the home folder's row Home folder rather than its folder on disk", async () => {
  serveFolders([
    {
      id: "1",
      kind: "home",
      name: "app.omnileaf",
      location: "/data/user/0/app.omnileaf",
      isAvailable: true,
    },
  ]);

  const { home } = await renderSettings();

  await expect
    .element(home.getByRole("heading", { name: "Home folder" }))
    .toBeVisible();
  await expect
    .element(home.getByText("/data/user/0/app.omnileaf"))
    .toBeVisible();
  await expect
    .element(home.getByText("app.omnileaf", { exact: true }))
    .not.toBeInTheDocument();
});

test("names the home folder in the app's own storage App storage on an Android tablet too", async () => {
  serveFolders([
    {
      id: "1",
      kind: "home",
      name: "app.omnileaf",
      location: "/data/user/0/app.omnileaf",
      isAvailable: true,
    },
  ]);
  await page.viewport(ANDROID_TABLET.width, ANDROID_TABLET.height);
  followCorePlatform("android");

  const { home } = await renderSettings({ platform: "android" });

  await expect.element(home.getByText("App storage")).toBeVisible();
  expect(home.getByText("/data/user/0/app.omnileaf").elements()).toHaveLength(
    0,
  );
});

test("tints the home folder's drive icon muted, as its path, on an Android phone", async () => {
  serveFolders([HOME]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");

  const { home } = await renderSettings({ platform: "android" });
  await expect.element(home.getByText("/data/Omnileaf")).toBeVisible();
  const drive = home.element().querySelector("[data-icon=hard-drive]");
  const path = home.getByText("/data/Omnileaf").element();
  if (drive === null) {
    throw new Error("the home folder drew no drive icon");
  }

  expect(getComputedStyle(drive).color).toBe(getComputedStyle(path).color);
});

test("offers Remove on linked folders only", async () => {
  serveFolders([HOME, COMICS]);

  const { home, folders } = await renderSettings();

  await expect
    .element(folders.getByRole("button", { name: "Remove Sample Comics" }))
    .toBeVisible();
  expect(home.getByRole("button", { name: /^Remove/ }).elements()).toHaveLength(
    0,
  );
});

test('shows Remove as an icon with "Remove folder" as the tooltip', async () => {
  serveFolders([HOME, COMICS]);

  const { folders } = await renderSettings();

  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toHaveTextContent("");
  await userEvent.hover(remove);

  await expect.element(remove).toHaveAccessibleDescription("Remove folder");
  await expect.element(remove).not.toHaveAttribute("title");
});

test("reaches Remove from the keyboard", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeVisible();
  folders
    .getByRole("button", { name: "Rescan Sample Comics" })
    .element()
    .focus();

  await userEvent.tab();

  await expect.element(remove).toHaveFocus();
});

test("removes a folder at once and offers to undo it", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, toasts, dialog } = await renderSettings({ removeFolder });

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Manga /media/Sample Manga");
  await expect
    .element(toasts.getByRole("listitem").filter({ hasText: "removed" }))
    .toHaveTextContent(
      "Sample Comics removed Its books left your library. Its files stay where they are. Undo Ctrl Z",
    );
  await expect.element(dialog).not.toBeInTheDocument();
  expect(removed).toEqual([]);
});

test("brings the folder back when its removal is undone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, toasts, notices } = await renderSettings({ removeFolder });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await toasts.getByRole("button", { name: "Undo" }).click();
  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect
    .element(folders.getByText("Sample Comics", { exact: true }))
    .toBeVisible();
  expect(removed).toEqual([]);
});

test("stops saying a folder is up to date once it is removed, and says it again when that is undone", async () => {
  serveFolders([HOME, COMICS, MANGA]);
  const pending = new PendingRescan();
  const { folders, toasts } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  pending.finish({ kind: "rescanned", ...NO_CHANGES });
  const report = folders.getByText("Sample Comics is up to date.");
  await expect.element(report).toBeVisible();

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await expect.element(report).not.toBeInTheDocument();
  await toasts.getByRole("button", { name: "Undo" }).click();
  await expect.element(report).toBeVisible();
});

test("says nothing of a folder that has left the library", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const pending = new PendingRescan();
  const { folders, notices } = await renderSettings({
    removeFolder,
    rescanFolder: pending.rescanFolder,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  pending.finish({ kind: "rescanned", ...NO_CHANGES });
  const report = folders.getByText("Sample Comics is up to date.");
  await expect.element(report).toBeVisible();
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect.poll(() => removed).toEqual([COMICS.id]);
  await expect.element(report).not.toBeInTheDocument();
});

async function removeComicsThenManga(folders: Locator): Promise<void> {
  const removeManga = folders.getByRole("button", {
    name: "Remove Sample Manga",
  });
  await expect.element(removeManga).toBeVisible();
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();
  await expect
    .element(folders.getByText("Sample Comics", { exact: true }))
    .not.toBeInTheDocument();
  await removeManga.click();
}

test("says no folders are linked once the last one is removed", async () => {
  const library = [HOME, COMICS];
  serveFolders(library);
  const { folders } = await renderSettings();

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  await expect
    .element(
      folders.getByText("No folders linked. Add one to fill your library."),
    )
    .toBeVisible();
});

test("shares one bar and one Undo between removals in quick succession", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, toasts } = await renderSettings({ removeFolder });

  await removeComicsThenManga(folders);

  await expect.element(folders.getByRole("listitem")).not.toBeInTheDocument();
  await expect
    .element(toasts.getByRole("listitem"))
    .toHaveTextContent(
      "2 removed Sample Comics and Sample Manga. Their files stay where they are. Undo Ctrl Z",
    );
  expect(removed).toEqual([]);
});

test("brings every folder of a shared removal back with one Undo", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, toasts, notices } = await renderSettings({ removeFolder });
  await removeComicsThenManga(folders);

  const shared = toasts.getByRole("listitem").filter({ hasText: "2 removed" });
  await expect.element(shared).toBeVisible();

  await shared.getByRole("button", { name: "Undo" }).click();
  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect
    .element(folders.getByRole("listitem").nth(1))
    .toHaveTextContent("Sample Manga /media/Sample Manga");
  expect(removed).toEqual([]);
});

test("shares one bar and one Undo between removals made while another notice is leaving an Android phone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { removeFolder, removed } = removingFrom(library);
  const { folders, toasts, notices } = await renderSettings({
    removeFolder,
    platform: "android",
  });
  const leaving: (() => void)[] = [];
  notices.waitForExits(
    () =>
      new Promise((gone) => {
        leaving.push(gone);
      }),
  );
  notices.offerUndo({ title: "An earlier change", undo: () => undefined });

  await removeComicsThenManga(folders);
  leaving.shift()?.();
  const shared = toasts.getByRole("listitem").filter({ hasText: "2 removed" });
  await shared.getByRole("button", { name: "Undo" }).click();
  leaving.shift()?.();

  await expect.element(folders.getByText("Sample Manga")).toBeVisible();
  await expect.element(folders.getByText("Sample Comics")).toBeVisible();
  await expect.element(shared).not.toBeInTheDocument();
  expect(notices.undoOffer).toBeUndefined();
  expect(removed).toEqual([]);
});

test("removes every folder of a shared removal for good once its Undo is gone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, notices } = await renderSettings({ removeFolder });
  await removeComicsThenManga(folders);

  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect.poll(() => removed).toEqual([COMICS.id, MANGA.id]);
});

test("removes the folder for good once its Undo is gone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { removeFolder, removed } = removingFrom(library);
  const { folders, notices } = await renderSettings({ removeFolder });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect.poll(() => removed).toEqual([COMICS.id]);
  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Manga /media/Sample Manga");
});

test("keeps a folder removed on an earlier visit gone once its removal lands", async () => {
  const library = [HOME, COMICS];
  serveFolders(library);
  const landing = Promise.withResolvers<undefined>();
  const removeFolder: RemoveFolder = async (id) => {
    await landing.promise;
    library.splice(
      library.findIndex((folder) => folder.id === id),
      1,
    );
    return { status: "ok", data: null };
  };
  const removals = new FolderRemovals();
  const earlier = await renderSettings({ removeFolder, removals });
  await earlier.folders
    .getByRole("button", { name: "Remove Sample Comics" })
    .click();
  earlier.notices.offerUndo({ title: "A later change", undo: () => undefined });
  await earlier.screen.unmount();
  const { folders } = await renderSettings({ removeFolder, removals });
  const nothingLinked = folders.getByText(
    "No folders linked. Add one to fill your library.",
  );
  await expect.element(nothingLinked).toBeVisible();

  landing.resolve(undefined);

  await expect.poll(() => library).toEqual([HOME]);
  await expect.poll(() => removals.has(COMICS.id as FolderId)).toBe(false);
  flushSync();
  expect(folders.getByText(COMICS.name, { exact: true }).query()).toBeNull();
  await expect.element(nothingLinked).toBeVisible();
});

test("brings the folder back and says so when it couldn't be removed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, notices } = await renderSettings({
    removeFolder: () =>
      Promise.resolve({
        status: "error",
        error: { code: "internal", message: "from the backend" },
      }),
  });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect
    .element(folders.getByRole("alert"))
    .toHaveTextContent("Couldn’t remove Sample Comics. Try again.");
  await expect
    .element(folders.getByText("Sample Comics", { exact: true }))
    .toBeVisible();
});

test("drops a folder that was already removed without reporting a failure", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  const { folders, notices } = await renderSettings({
    removeFolder: () => {
      library.splice(library.indexOf(COMICS), 1);
      return Promise.resolve({
        status: "error",
        error: { code: "folderNotFound", message: "from the backend" },
      });
    },
  });
  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  notices.offerUndo({ title: "A later change", undo: () => undefined });

  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Manga /media/Sample Manga");
  await expect.element(folders.getByRole("alert")).not.toBeInTheDocument();
});

test("offers to rescan every folder, the home folder too", async () => {
  serveFolders([HOME, COMICS]);

  const { home, folders } = await renderSettings();

  await expect
    .element(home.getByRole("button", { name: "Rescan Omnileaf" }))
    .toBeVisible();
  await expect
    .element(folders.getByRole("button", { name: "Rescan Sample Comics" }))
    .toBeVisible();
});

test("shows Rescan as an icon with its verb as the tooltip", async () => {
  serveFolders([HOME, COMICS]);

  const { home, folders } = await renderSettings();

  for (const rescan of [
    home.getByRole("button", { name: "Rescan Omnileaf" }),
    folders.getByRole("button", { name: "Rescan Sample Comics" }),
  ]) {
    await expect.element(rescan).toHaveTextContent("");
    await userEvent.hover(rescan);

    await expect.element(rescan).toHaveAccessibleDescription("Rescan");
    await expect.element(rescan).not.toHaveAttribute("title");
  }
});

test("reaches Rescan from the keyboard", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings();
  const rescan = folders.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(rescan).toBeVisible();
  folders
    .getByRole("button", { name: "Remove Sample Comics" })
    .element()
    .focus();

  await userEvent.tab({ shift: true });

  await expect.element(rescan).toHaveFocus();
});

test("spins only the Rescan icon of the folder being rescanned", async () => {
  serveFolders([HOME, COMICS]);
  const pending = new PendingRescan();
  const { home, folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  const rescan = folders.getByRole("button", { name: "Rescan Sample Comics" });

  await rescan.click();

  await expect
    .element(rescan.getByRole("img", { includeHidden: true }))
    .toHaveClass("motion-safe:animate-spin");
  await expect
    .element(
      home
        .getByRole("button", { name: "Rescan Omnileaf" })
        .getByRole("img", { includeHidden: true }),
    )
    .not.toHaveClass("motion-safe:animate-spin");
});

test("stops spinning the Rescan icon once the rescan finishes", async () => {
  serveFolders([HOME, COMICS]);
  const pending = new PendingRescan();
  const { folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  const rescan = folders.getByRole("button", { name: "Rescan Sample Comics" });
  await rescan.click();

  pending.finish({ kind: "rescanned", ...NO_CHANGES });

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Sample Comics is up to date.");
  await expect
    .element(rescan.getByRole("img", { includeHidden: true }))
    .not.toHaveClass("motion-safe:animate-spin");
});

test("reports what a rescan found changed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: rescanning({
      kind: "rescanned",
      ...NO_CHANGES,
      added: 2,
      updated: 1,
      moved: 1,
      removed: 3,
    }),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect.element(folders.getByText("3 books removed.")).toBeVisible();
  expect(linesOf(rescanReport(folders))).toEqual([
    "Rescanned Sample Comics.",
    "2 books added.",
    "1 book updated.",
    "1 book moved or renamed.",
    "3 books removed.",
  ]);
});

test("says a folder is up to date when the rescan found nothing changed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings();

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Sample Comics is up to date.");
});

test("reports the books and folders a rescan couldn't read or open yet", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: rescanning({
      kind: "rescanned",
      ...NO_CHANGES,
      unreadableBooks: 1,
      unsupportedBooks: 3,
      unreadableFolders: 2,
    }),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(folders.getByText("Couldn’t read 2 folders inside it."))
    .toBeVisible();
  expect(linesOf(rescanReport(folders))).toEqual([
    "Sample Comics is up to date.",
    "Couldn’t read 1 book in it.",
    "3 files are RAR archives, which this version can’t open yet.",
    "Couldn’t read 2 folders inside it.",
  ]);
});

test("names each type of file a rescan skipped", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: scanSource.rescanning((id) =>
      Promise.resolve({
        id,
        name: "",
        outcome: { kind: "rescanned", ...NO_CHANGES, unsupportedBooks: 4 },
        skippedTypes: [
          { fileType: "cbr", files: 3, firstLocations: [] },
          { fileType: "rar", files: 1, firstLocations: [] },
        ],
      }),
    ),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(folders.getByText("1 RAR file can’t be opened yet."))
    .toBeVisible();
  expect(linesOf(rescanReport(folders))).toEqual([
    "Sample Comics is up to date.",
    "3 CBR files can’t be opened yet.",
    "1 RAR file can’t be opened yet.",
  ]);
});

test("shows how far a rescan has got", async () => {
  serveFolders([HOME, COMICS]);
  const pending = new PendingRescan();
  const { folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  void pending.report({ stage: "reading", scanned: 3, total: 7 });

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Checking Sample Comics for changes");
  await expect
    .element(folders.getByRole("progressbar"))
    .toHaveAttribute("aria-valuenow", "3");
  await expect.element(folders.getByText("3 of 7 books")).toBeVisible();
});

test("keeps a rescan's report when word of it arrives after it finished", async () => {
  serveFolders([HOME, COMICS]);
  const pending = new PendingRescan();
  const { folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  pending.finish({ kind: "rescanned", ...NO_CHANGES });
  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Sample Comics is up to date.");

  void pending.report({ stage: "reading", scanned: 2, total: 2 });

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Sample Comics is up to date.");
  await expect
    .element(folders.getByRole("progressbar"))
    .not.toBeInTheDocument();
});

test("lets one rescan run at a time", async () => {
  serveFolders([HOME, COMICS, MANGA]);
  const pending = new PendingRescan();
  const { home, folders } = await renderSettings({
    rescanFolder: pending.rescanFolder,
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(folders.getByRole("button", { name: "Rescan Sample Manga" }))
    .toBeDisabled();
  await expect
    .element(home.getByRole("button", { name: "Rescan Omnileaf" }))
    .toBeDisabled();
});

test("keeps the books of a folder the rescan couldn't reach", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: rescanning({ kind: "unreachable" }),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent(
      "Sample Comics isn’t available. Its books stay in your library until it’s back.",
    );
});

function emptyingComics(): {
  library: WireFolder[];
  rescanFolder: RescanFolder;
} {
  const library = [HOME, COMICS];
  return {
    library,
    rescanFolder: (id) => {
      library.splice(1, 1, { ...COMICS, isAvailable: false });
      return FOUND_EMPTY(id);
    },
  };
}

function comicsRow(folders: Locator): Locator {
  return folders.getByRole("listitem").filter({ hasText: COMICS.name });
}

const REMOVAL_FAILED: RemoveFolderBooks = () =>
  Promise.resolve({
    status: "error",
    error: { code: "internal", message: "from the backend" },
  });

test("marks a folder the rescan found empty as having no books, not as unavailable", async () => {
  const { library, rescanFolder } = emptyingComics();
  serveFolders(library);
  const { folders } = await renderSettings({ rescanFolder });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(comicsRow(folders).getByText(/^Looks empty\b/))
    .toBeVisible();
  await expect
    .element(comicsRow(folders).getByText("Not available"))
    .not.toBeInTheDocument();
});

test("warns under its row that a folder the rescan found empty looks empty", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({ rescanFolder: FOUND_EMPTY });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  const warning = comicsRow(folders).getByRole("status");
  await expect
    .element(
      warning.getByRole("heading", { name: "Sample Comics looks empty" }),
    )
    .toBeVisible();
  await expect
    .element(
      warning.getByText(
        "Its books stay in your library in case its drive isn’t connected. If you emptied it, remove them.",
      ),
    )
    .toBeVisible();
  await expect
    .element(warning.getByRole("button", { name: "Rescan", exact: true }))
    .toBeVisible();
  await expect
    .element(warning.getByRole("button", { name: "Remove its books" }))
    .toBeVisible();
});

function blurWhatHasFocus(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

test("shows a folder that looks empty in the file manager and keeps focus on its button", async () => {
  const shown: unknown[] = [];
  serveFolders([HOME, COMICS], (id) => {
    shown.push(id);
    blurWhatHasFocus();
    return null;
  });
  const { folders, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  const show = folders.getByRole("button", {
    name: "Show in folder, Sample Comics",
  });

  await show.click();

  await expect.poll(() => shown).toEqual([COMICS.id]);
  await expect.element(show).toHaveFocus();
  expect(toasts.getByRole("status").elements()).toEqual([]);
});

test("says a folder that looks empty could not be opened, and keeps its card", async () => {
  serveFolders([HOME, COMICS], () => {
    blurWhatHasFocus();
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a failed command rejects with its plain error object, which is what the bindings read
    throw { code: "fileManagerUnavailable", message: "no such folder" };
  });
  const { folders, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  const show = folders.getByRole("button", {
    name: "Show in folder, Sample Comics",
  });

  await show.click();

  await expect
    .element(
      toasts.getByText(
        "Couldn’t open Sample Comics. It may have moved, or its drive isn’t connected.",
      ),
    )
    .toBeVisible();
  await expect
    .element(
      folders.getByRole("heading", { name: "Sample Comics looks empty" }),
    )
    .toBeVisible();
  await expect.element(show).toHaveFocus();
});

test("opens a folder that looks empty once while an open is in progress, and offers it again after a failure", async () => {
  const opening = Promise.withResolvers<null>();
  let opens = 0;
  serveFolders([HOME, COMICS], () => {
    opens += 1;
    return opening.promise;
  });
  const { folders, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  const show = folders.getByRole("button", {
    name: "Show in folder, Sample Comics",
  });
  await expect.element(show).toBeEnabled();

  const button = show.element();
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("Show the folder is not a button");
  }
  button.click();
  button.click();

  await expect.element(show).toBeDisabled();
  expect(opens).toBe(1);
  opening.reject({ code: "fileManagerUnavailable", message: "no such folder" });
  await expect
    .element(toasts.getByText("Couldn’t open Sample Comics", { exact: false }))
    .toBeVisible();
  await expect.element(show).toBeEnabled();
  expect(opens).toBe(1);
});

test("offers only Show the folder on an Android phone's card for a folder that looks empty", async () => {
  serveFolders([HOME, COMICS], () => null);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { screen } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    platform: "android",
  });
  await screen.getByRole("button", { name: "Rescan Sample Comics" }).click();

  const card = screen.getByRole("status", {
    name: "Sample Comics looks empty",
  });

  await expect
    .element(
      card.getByRole("button", { name: "Show the folder, Sample Comics" }),
    )
    .toBeVisible();
  expect(card.getByRole("button").elements()).toHaveLength(1);
});

test("leaves a folder found empty out of the rescan report, since its warning says it", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({ rescanFolder: FOUND_EMPTY });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(folders.getByRole("button", { name: "Remove its books" }))
    .toBeVisible();
  expect(
    folders
      .getByText("Found no books in Sample Comics", { exact: false })
      .elements(),
  ).toEqual([]);
});

test("keeps the warning of a folder found empty while another folder is rescanned", async () => {
  serveFolders([HOME, COMICS, MANGA]);
  const rescans: RescanOutcome[] = [
    { kind: "foundEmpty" },
    { kind: "rescanned", ...NO_CHANGES },
  ];
  const { folders } = await renderSettings({
    rescanFolder: (id) =>
      rescanning(rescans.shift() ?? { kind: "foundEmpty" })(id),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await expect
    .element(folders.getByRole("button", { name: "Remove its books" }))
    .toBeVisible();

  await folders.getByRole("button", { name: "Rescan Sample Manga" }).click();

  await expect
    .element(folders.getByText("Sample Manga is up to date."))
    .toBeVisible();
  await expect
    .element(folders.getByRole("button", { name: "Remove its books" }))
    .toBeVisible();
});

test("rescans a folder found empty from its warning", async () => {
  serveFolders([HOME, COMICS]);
  const rescans: RescanOutcome[] = [
    { kind: "foundEmpty" },
    { kind: "rescanned", ...NO_CHANGES, added: 2 },
  ];
  const { folders } = await renderSettings({
    rescanFolder: (id) =>
      rescanning(rescans.shift() ?? { kind: "foundEmpty" })(id),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await comicsRow(folders)
    .getByRole("button", { name: "Rescan", exact: true })
    .click();

  await expect.element(folders.getByText("2 books added.")).toBeVisible();
  await expect
    .element(folders.getByRole("button", { name: "Remove its books" }))
    .not.toBeInTheDocument();
});

test("takes a completed rescan count off the screen when its replacement is empty", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings();
  await expect.element(comicsRow(folders)).toBeVisible();
  await scanSource.scans.rescan(COMICS.id, "never", () =>
    Promise.resolve({
      id: COMICS.id,
      name: COMICS.name,
      outcome: { kind: "rescanned", ...NO_CHANGES, added: 2 },
    }),
  );
  const count = folders.getByText("2 books added.");
  await expect.element(count).toBeVisible();

  scanSource.tellAll();

  await expect.element(count).not.toBeInTheDocument();
});

test("asks before removing the books of a folder found empty", async () => {
  serveFolders([HOME, COMICS]);
  const removedFrom: FolderId[] = [];
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: (id) => {
      removedFrom.push(id);
      return BOOKS_REMOVED(id);
    },
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await folders.getByRole("button", { name: "Remove its books" }).click();

  await expect
    .element(
      dialog.getByRole("heading", {
        name: "Remove its books?",
      }),
    )
    .toBeVisible();
  expect(removedFrom).toEqual([]);
});

test("shows the folder with its place and books, and what goes with them", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await folders.getByRole("button", { name: "Remove its books" }).click();

  await expect
    .element(dialog.getByText("Sample Comics", { exact: true }))
    .toBeVisible();
  await expect
    .element(
      dialog.getByText("/media/Sample Comics · 342 books in your library"),
    )
    .toBeVisible();
  await expect
    .element(
      dialog.getByText(
        "The folder stays linked, and its files are never touched. Reading progress is kept and comes back if the books do.",
      ),
    )
    .toBeVisible();
});

test("offers to remove the books without a count when they couldn't be counted", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    countFolderBooks: () =>
      Promise.resolve({
        status: "error",
        error: { code: "internal", message: "from the backend" },
      }),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await folders.getByRole("button", { name: "Remove its books" }).click();

  await expect
    .element(dialog.getByRole("heading", { name: "Remove its books?" }))
    .toBeVisible();
  await expect
    .element(dialog.getByRole("button", { name: "Remove the books" }))
    .toBeVisible();
});

test("drops the question to remove the books once the folder is rescanned while they're counted", async () => {
  serveFolders([HOME, COMICS]);
  let finishCounting: (books: number) => void = () => undefined;
  const rescans: RescanOutcome[] = [{ kind: "foundEmpty" }];
  const { folders, dialog } = await renderSettings({
    rescanFolder: (id) => {
      const outcome = rescans.shift();
      return outcome === undefined
        ? new Promise(() => undefined)
        : rescanning(outcome)(id);
    },
    countFolderBooks: () =>
      new Promise((resolve) => {
        finishCounting = (books) => {
          resolve({ status: "ok", data: books });
        };
      }),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();
  await comicsRow(folders)
    .getByRole("button", { name: "Rescan", exact: true })
    .click();

  finishCounting(BOOKS_IN_COMICS);

  await expect.element(folders.getByRole("progressbar")).toBeInTheDocument();
  expect(dialog.elements()).toEqual([]);
});

test("starts the question to remove the books on Cancel", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await folders.getByRole("button", { name: "Remove its books" }).click();

  await expect
    .element(dialog.getByRole("button", { name: "Cancel" }))
    .toHaveFocus();
});

test("keeps the books and the warning when the question is cancelled", async () => {
  serveFolders([HOME, COMICS]);
  const removedFrom: FolderId[] = [];
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: (id) => {
      removedFrom.push(id);
      return BOOKS_REMOVED(id);
    },
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  const removeItsBooks = folders.getByRole("button", {
    name: "Remove its books",
  });
  await removeItsBooks.click();

  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  expect(removedFrom).toEqual([]);
  await expect.element(removeItsBooks).toHaveFocus();
});

test("removes the books once asked, says how many went and moves to the folder's row", async () => {
  const { library, rescanFolder } = emptyingComics();
  serveFolders(library);
  const removedFrom: FolderId[] = [];
  const { folders, dialog, toasts } = await renderSettings({
    rescanFolder,
    removeFolderBooks: (id) => {
      removedFrom.push(id);
      library.splice(1, 1, COMICS);
      return BOOKS_REMOVED(id);
    },
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();

  await dialog.getByRole("button", { name: "Remove 342 books" }).click();

  await expect
    .element(toasts)
    .toHaveTextContent("Removed 3 books of Sample Comics");
  expect(removedFrom).toEqual([COMICS.id]);
  await expect.element(comicsRow(folders)).toHaveFocus();
  await expect
    .element(comicsRow(folders))
    .toHaveTextContent("Sample Comics /media/Sample Comics");
});

test("offers no undo once the books of a folder found empty are removed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, dialog, notices, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: BOOKS_REMOVED,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();

  await dialog.getByRole("button", { name: "Remove 342 books" }).click();

  await expect
    .element(toasts.getByText("Removed 3 books of Sample Comics"))
    .toBeVisible();
  expect(notices.undoOffer).toBeUndefined();
});

test("rescans a folder whose books stayed because it holds books again", async () => {
  serveFolders([HOME, COMICS]);
  const outcomes: RescanOutcome[] = [
    { kind: "foundEmpty" },
    { kind: "rescanned", ...NO_CHANGES, added: 2 },
  ];
  const { folders, dialog, toasts } = await renderSettings({
    rescanFolder: (id) =>
      rescanning(outcomes.shift() ?? { kind: "foundEmpty" })(id),
    removeFolderBooks: () =>
      Promise.resolve({ status: "ok", data: { kind: "kept" } }),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();

  await dialog.getByRole("button", { name: "Remove 342 books" }).click();

  await expect.element(folders.getByText("2 books added.")).toBeVisible();
  expect(toasts.getByText(/^Removed/).elements()).toEqual([]);
  await expect.element(comicsRow(folders)).toHaveFocus();
});

test("turns the warning into an alert when the books couldn't be removed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders, dialog } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: REMOVAL_FAILED,
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();

  await dialog.getByRole("button", { name: "Remove 342 books" }).click();

  const alert = comicsRow(folders).getByRole("alert");
  await expect
    .element(alert.getByRole("heading", { name: "Couldn’t remove the books" }))
    .toBeVisible();
  await expect
    .element(
      alert.getByText(
        "Nothing in your library has changed. Try again, or rescan Sample Comics first.",
      ),
    )
    .toBeVisible();
  await expect
    .element(alert.getByRole("button", { name: "Rescan", exact: true }))
    .toBeVisible();
  await expect
    .element(alert.getByRole("button", { name: "Try again" }))
    .toHaveFocus();
});

test("tries removing the books again without asking again", async () => {
  serveFolders([HOME, COMICS]);
  const results = [REMOVAL_FAILED, BOOKS_REMOVED];
  const { folders, dialog, toasts } = await renderSettings({
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: (id) => (results.shift() ?? BOOKS_REMOVED)(id),
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await folders.getByRole("button", { name: "Remove its books" }).click();
  await dialog.getByRole("button", { name: "Remove 342 books" }).click();

  await folders.getByRole("button", { name: "Try again" }).click();

  await expect
    .element(toasts)
    .toHaveTextContent("Removed 3 books of Sample Comics");
  expect(dialog.elements()).toEqual([]);
});

test("never offers to remove the books of a folder the rescan couldn't reach", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: rescanning({ kind: "unreachable" }),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent(
      "Sample Comics isn’t available. Its books stay in your library until it’s back.",
    );
  expect(
    folders.getByRole("button", { name: "Remove its books" }).elements(),
  ).toEqual([]);
});

test("says when a rescan failed", async () => {
  serveFolders([HOME, COMICS]);
  const { folders } = await renderSettings({
    rescanFolder: () =>
      Promise.resolve({
        status: "error",
        error: { code: "internal", message: "from the backend" },
      }),
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(rescanReport(folders))
    .toHaveTextContent("Couldn’t rescan Sample Comics. Try again.");
});

test("reports a rescan of the home folder under the home folder", async () => {
  serveFolders([HOME, COMICS]);
  const { home } = await renderSettings();

  await home.getByRole("button", { name: "Rescan Omnileaf" }).click();

  await expect
    .element(home.getByRole("status"))
    .toHaveTextContent("Omnileaf is up to date.");
});

test("marks a folder that isn't available", async () => {
  serveFolders([HOME, { ...COMICS, isAvailable: false }]);

  const { folders } = await renderSettings();

  await expect
    .element(folders.getByRole("listitem"))
    .toHaveTextContent("Sample Comics Not available · /media/Sample Comics");
});

test("shows a folder as available once a rescan reaches it again", async () => {
  const library = [HOME, { ...COMICS, isAvailable: false }];
  serveFolders(library);
  const { folders } = await renderSettings({
    rescanFolder: (id) => {
      library.splice(1, 1, COMICS);
      return NOTHING_CHANGED(id);
    },
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(folders.getByRole("listitem"))
    .not.toHaveTextContent("Not available");
});

for (const [platform, label] of [
  ["linux", "Change"],
  ["windows", "Change"],
  ["macos", "Change…"],
] as const) {
  test(`offers Change on the home folder on ${platform}, before Rescan`, async () => {
    serveFolders([HOME, COMICS]);

    const { home } = await renderSettings({ platform });

    await expect
      .element(home.getByRole("button", { name: label, exact: true }))
      .toBeVisible();
    expect(
      home
        .getByRole("button")
        .elements()
        .map(
          (button) =>
            button.getAttribute("aria-label") ?? button.textContent.trim(),
        ),
    ).toEqual([label, "Rescan Omnileaf"]);
  });
}

for (const platform of ["android", "ios"] as const) {
  test(`offers no Change on the home folder on ${platform}`, async () => {
    serveFolders([HOME, COMICS]);

    const { home } = await renderSettings({ platform });

    await expect
      .element(home.getByRole("button", { name: "Rescan Omnileaf" }))
      .toBeVisible();
    expect(
      home.getByRole("button", { name: /^Change/ }).elements(),
    ).toHaveLength(0);
  });
}

test("says on a desktop that Change moves what the home folder keeps", async () => {
  serveFolders([HOME, COMICS]);

  const { home } = await renderSettings();

  await expect
    .element(
      home.getByText(
        "Progress, settings and backups live here. Change moves them.",
      ),
    )
    .toBeVisible();
});

test("moves the library into an empty folder chosen with Change", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked({ kind: "empty" });
  const { home } = await renderSettings({ homeCommands: asked.commands });

  await home.getByRole("button", { name: "Change", exact: true }).click();

  await expect.poll(() => asked.moves).toBe(1);
});

test("leaves everything as it was when the folder chooser is cancelled", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(null);
  const { home, dialog } = await renderSettings({
    homeCommands: asked.commands,
  });
  const change = home.getByRole("button", { name: "Change", exact: true });

  await change.click();

  await expect.element(change).not.toHaveAttribute("aria-disabled");
  await expect.element(dialog).not.toBeInTheDocument();
  expect([asked.moves, asked.uses]).toEqual([0, 0]);
});

test("shows the library found in the chosen folder before using it", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(FOUND_CHOICE);
  const { home, dialog } = await renderSettings({
    homeCommands: asked.commands,
  });

  await home.getByRole("button", { name: "Change", exact: true }).click();

  await expect
    .element(dialog.getByRole("heading", { name: "A library is already here" }))
    .toBeVisible();
  await expect.element(dialog.getByText(CHOSEN_HOME)).toBeVisible();
  await expect
    .element(
      dialog.getByText(
        `${String(FOUND_SERIES)} series · ${String(FOUND_BOOKS)} books`,
      ),
    )
    .toBeVisible();
  expect(asked.uses).toBe(0);
});

test("uses the found library once Use this library is pressed", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(FOUND_CHOICE);
  const { home, dialog } = await renderSettings({
    homeCommands: asked.commands,
  });
  await home.getByRole("button", { name: "Change", exact: true }).click();

  await dialog.getByRole("button", { name: "Use this library" }).click();

  await expect.poll(() => asked.uses).toBe(1);
});

test("goes back to Change when the found library is turned down", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(FOUND_CHOICE);
  const { home, dialog } = await renderSettings({
    homeCommands: asked.commands,
  });
  const change = home.getByRole("button", { name: "Change", exact: true });
  await change.click();

  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(change).toHaveFocus();
  expect(asked.uses).toBe(0);
});

for (const [choice, title] of [
  [{ kind: "overlapsHome" }, "Couldn’t move your library there"],
  [{ kind: "foundFromANewerVersion" }, "That library is from a newer Omnileaf"],
] as const) {
  test(`warns "${title}" and moves nothing`, async () => {
    serveFolders([HOME, COMICS]);
    const asked = new HomeCommandsAsked(choice);
    const { home, toasts } = await renderSettings({
      homeCommands: asked.commands,
    });

    await home.getByRole("button", { name: "Change", exact: true }).click();

    await expect.element(toasts.getByText(title)).toBeVisible();
    expect(asked.moves).toBe(0);
  });
}

test("warns and lets Change work again when the move fails", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked({ kind: "empty" });
  asked.failsToAct = true;
  const { home, toasts } = await renderSettings({
    homeCommands: asked.commands,
  });
  const change = home.getByRole("button", { name: "Change", exact: true });

  await change.click();

  await expect
    .element(toasts.getByText("Couldn’t use that folder"))
    .toBeVisible();
  await expect.element(change).not.toHaveAttribute("aria-disabled");
});

test("warns when the found library can't be used", async () => {
  serveFolders([HOME, COMICS]);
  const asked = new HomeCommandsAsked(FOUND_CHOICE);
  asked.failsToAct = true;
  const { home, dialog, toasts } = await renderSettings({
    homeCommands: asked.commands,
  });
  await home.getByRole("button", { name: "Change", exact: true }).click();

  await dialog.getByRole("button", { name: "Use this library" }).click();

  await expect
    .element(toasts.getByText("Couldn’t use that folder"))
    .toBeVisible();
});

async function renderOnIphone() {
  serveFolders([HOME, COMICS, MANGA]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  return renderSettings({ platform: "ios" });
}

test("insets the divider between linked folders 50 points on an iPhone", async () => {
  const { folders } = await renderOnIphone();

  await expect.element(folders.getByRole("listitem").first()).toBeVisible();
  const first = folders.getByRole("listitem").first().element();

  expect(getComputedStyle(first, "::after").insetInlineStart).toBe("50px");
});

test("sets the home folder in 17 point regular type with its place in 15 point UI type on an iPhone", async () => {
  const { home } = await renderOnIphone();

  const heading = home.getByRole("heading", { name: "Home folder" });
  await expect.element(heading).toBeVisible();
  const title = getComputedStyle(heading.element());
  const place = getComputedStyle(
    home.element().querySelector("code") ?? document.body,
  );

  expect({
    titleSize: title.fontSize,
    titleWeight: title.fontWeight,
    placeSize: place.fontSize,
    isMono: place.fontFamily.includes("mono"),
  }).toEqual({
    titleSize: "17px",
    titleWeight: "400",
    placeSize: "15px",
    isMono: false,
  });
});

test("sets the home hint as a 13 point footer on an iPhone", async () => {
  const { home } = await renderOnIphone();

  const hintText = home.getByText(/^The library stays inside the app/);
  await expect.element(hintText).toBeVisible();
  const hint = getComputedStyle(hintText.element());

  expect({ size: hint.fontSize, line: hint.lineHeight }).toEqual({
    size: "13px",
    line: "18px",
  });
});

test("draws Rescan in the accent colour on an iPhone", async () => {
  const { folders } = await renderOnIphone();

  const rescan = folders.getByRole("button", { name: "Rescan Sample Comics" });
  await expect.element(rescan).toBeVisible();

  expect(getComputedStyle(rescan.element()).color).toBe(
    resolvedColour("--color-accent", "color"),
  );
});

test("ends the linked folders with an Add a folder row in accent type on an iPhone", async () => {
  const { folders } = await renderOnIphone();

  const add = folders.getByRole("button", { name: "Add a folder" });
  await expect.element(add).toBeVisible();
  const style = getComputedStyle(add.element());
  const row = folders
    .getByRole("listitem")
    .last()
    .element()
    .getBoundingClientRect();
  const box = add.element().getBoundingClientRect();
  const glyph = (
    add.element().querySelector("[data-icon]") ?? add.element()
  ).getBoundingClientRect();

  expect({
    size: style.fontSize,
    weight: style.fontWeight,
    ink: style.color,
    height: box.height,
    glyphStart: glyph.left - box.left,
    isOutlined: style.borderTopWidth !== "0px",
  }).toEqual({
    size: "17px",
    weight: "400",
    ink: resolvedColour("--color-accent", "color"),
    height: 52,
    glyphStart: 16,
    isOutlined: false,
  });
  expect(box.top).toBeGreaterThanOrEqual(row.bottom);
});

test("draws no divider above Add a folder while no folder is linked on an iPhone", async () => {
  serveFolders([HOME]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const { folders } = await renderSettings({ platform: "ios" });

  const add = folders.getByRole("button", { name: "Add a folder" });
  await expect.element(add).toBeVisible();
  const row = add.element().parentElement;

  expect(
    getComputedStyle(row ?? document.body, "::before").borderTopWidth,
  ).toBe("0px");
});

test("draws a focus outline on the Add a folder row on an iPhone", async () => {
  const { folders } = await renderOnIphone();

  const add = folders.getByRole("button", { name: "Add a folder" });
  await expect.element(add).toBeVisible();

  expect(add.element().getAttribute("class")).toContain(
    "focus-visible:outline-2",
  );
});

const FULL_SWIPE_SHARE = 0.75;
const SHORT_SWIPE_PX = -80;

function isUncovered(control: Locator): boolean {
  const top = touchedAt(control.element());
  return top !== null && control.element().contains(top);
}

function comicsTitle(folders: Locator): Element {
  return comicsRow(folders)
    .getByText(COMICS.name, { exact: true })
    .first()
    .element();
}

test("keeps Remove behind the row until the row is swiped toward its start on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();
  expect(isUncovered(remove)).toBe(false);

  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);

  await expect.poll(() => isUncovered(remove)).toBe(true);
  await expect.element(remove).toHaveTextContent("Remove");
});

test("takes a press on Remove from the moment the row opens, while it still slides off it, on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();
  const row = comicsTitle(folders).closest("[data-swiped]");

  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);
  flushSync();

  expect(row?.getAnimations()).toHaveLength(1);
  expect(remove.element().contains(touchedAt(remove.element()))).toBe(true);
});

test("draws the swiped Remove as a red capsule 10 points past the row and 16 from its end on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();

  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);

  const gapToRow = () =>
    Math.round(
      remove.element().getBoundingClientRect().left -
        (comicsTitle(folders).closest("[data-swiped]")?.getBoundingClientRect()
          .right ?? 0),
    );
  await expect.poll(gapToRow).toBe(10);
  const row = comicsRow(folders).element().getBoundingClientRect();
  const action = remove.element().getBoundingClientRect();
  const style = getComputedStyle(remove.element());
  expect({
    end: Math.round(row.right - action.right),
    fill: style.backgroundColor,
    ink: style.color,
    size: style.fontSize,
    line: style.lineHeight,
    isCapsule:
      Number.parseFloat(style.borderTopLeftRadius) >= action.height / 2,
    paddingInline: style.paddingInlineStart,
    minInline: style.minInlineSize,
  }).toEqual({
    end: 16,
    fill: resolvedColour("--color-native-swipe-destructive", "backgroundColor"),
    ink: resolvedColour("--color-native-on-swipe-destructive", "color"),
    size: "17px",
    line: "22px",
    isCapsule: true,
    paddingInline: "14px",
    minInline: "60px",
  });
});

test("removes a folder from its swiped Remove at once and offers to undo it on an iPhone", async () => {
  const { folders, notices } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();
  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);
  await expect.poll(() => isUncovered(remove)).toBe(true);

  await remove.click();

  await expect
    .poll(() => notices.undoOffer?.title)
    .toBe("Sample Comics removed");
  await expect
    .element(folders.getByRole("listitem").filter({ hasText: COMICS.name }))
    .not.toBeInTheDocument();
});

test("removes a folder swiped all the way across on an iPhone", async () => {
  const { folders, notices } = await renderOnIphone();
  await expect.element(comicsRow(folders)).toBeInTheDocument();
  const width = comicsRow(folders).element().getBoundingClientRect().width;

  swipeAcross(comicsTitle(folders), -width * FULL_SWIPE_SHARE);

  await expect
    .poll(() => notices.undoOffer?.title)
    .toBe("Sample Comics removed");
});

test("opens the row on Remove when the keyboard reaches it on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();
  folders
    .getByRole("button", { name: "Rescan Sample Comics" })
    .element()
    .focus();

  await userEvent.tab();

  await expect.element(remove).toHaveFocus();
  await expect.poll(() => isUncovered(remove)).toBe(true);
});

test("closes the row once the keyboard leaves Remove on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();
  remove.element().focus();
  await expect.poll(() => isUncovered(remove)).toBe(true);

  await userEvent.tab();

  await expect.poll(() => isUncovered(remove)).toBe(false);
});

test("keeps Remove as an icon beside Rescan, with no swipe, on an Android phone", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { folders } = await renderSettings({ platform: "android" });
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeVisible();

  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);

  await expect.element(remove).toHaveTextContent("");
  expect(isUncovered(remove)).toBe(true);
  expect(comicsRow(folders).element().querySelector("[data-swiped]")).toBe(
    null,
  );
});

function mangaTitle(folders: Locator): Element {
  return folders
    .getByRole("listitem")
    .filter({ hasText: MANGA.name })
    .getByText(MANGA.name, { exact: true })
    .first()
    .element();
}

test("drops the divider under a row swiped open on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Comics" });
  await expect.element(remove).toBeInTheDocument();

  swipeAcross(comicsTitle(folders), SHORT_SWIPE_PX);

  await expect.poll(() => isUncovered(remove)).toBe(true);
  expect(
    getComputedStyle(comicsRow(folders).element(), "::after").display,
  ).toBe("none");
});

test("drops the divider above Add a folder while the last row is swiped open on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  const remove = folders.getByRole("button", { name: "Remove Sample Manga" });
  await expect.element(remove).toBeInTheDocument();

  swipeAcross(mangaTitle(folders), SHORT_SWIPE_PX);

  await expect.poll(() => isUncovered(remove)).toBe(true);
  const addRow = folders
    .getByRole("button", { name: "Add a folder" })
    .element().parentElement;
  expect(
    getComputedStyle(addRow ?? document.body, "::before").borderTopWidth,
  ).toBe("0px");
});

test("keeps a row in place and square when it is dragged toward its end on an iPhone", async () => {
  const { folders } = await renderOnIphone();
  await expect.element(comicsRow(folders)).toBeInTheDocument();
  const title = comicsTitle(folders);
  const content = title.closest("[data-swiped]");
  title.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
      clientX: 100,
      clientY: 10,
    }),
  );

  title.dispatchEvent(
    new PointerEvent("pointermove", {
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
      clientX: 180,
      clientY: 10,
    }),
  );

  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(content?.getBoundingClientRect().left).toBe(
    comicsRow(folders).element().getBoundingClientRect().left,
  );
  expect(content?.getAttribute("class")).not.toContain("rounded-full");
});

async function renderFoundEmptyOnIphone() {
  serveFolders([HOME, COMICS, MANGA]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const shown = await renderSettings({
    platform: "ios",
    rescanFolder: FOUND_EMPTY,
  });
  await shown.folders
    .getByRole("button", { name: "Rescan Sample Comics" })
    .click();
  const warning = page
    .getByRole("status")
    .filter({ hasText: "Sample Comics looks empty" });
  await expect.element(warning).toBeVisible();
  return { ...shown, warning };
}

function isBefore(one: Element, other: Element): boolean {
  return Boolean(
    one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

test("warns above the folders on an iPhone that a folder found empty looks empty, with Remove its books and Rescan", async () => {
  const { folders, warning } = await renderFoundEmptyOnIphone();

  expect({
    isAboveFolders: isBefore(warning.element(), folders.element()),
    isInFolders: folders.element().contains(warning.element()),
    actions: warning
      .getByRole("button")
      .elements()
      .map((button) => button.textContent.trim()),
  }).toEqual({
    isAboveFolders: true,
    isInFolders: false,
    actions: ["Remove its books", "Rescan"],
  });
});

test("draws the looks empty warning as a warning card with full-width action rows on an iPhone", async () => {
  const { warning } = await renderFoundEmptyOnIphone();

  const card = getComputedStyle(warning.element());
  const title = getComputedStyle(
    warning
      .getByRole("heading", { name: "Sample Comics looks empty" })
      .element(),
  );
  const body = getComputedStyle(
    warning.getByText(/^Its books stay in your library/).element(),
  );
  const rescan = warning.getByRole("button", { name: "Rescan", exact: true });
  const action = getComputedStyle(rescan.element());
  const cardBox = warning.element().getBoundingClientRect();
  const actionBox = rescan.element().getBoundingClientRect();
  const glyph = (
    rescan.element().querySelector("[data-icon]") ?? rescan.element()
  ).getBoundingClientRect();
  expect({
    fill: card.backgroundColor,
    ink: card.color,
    radius: card.borderTopLeftRadius,
    padding: [card.paddingTop, card.paddingInlineStart],
    title: [title.fontSize, title.lineHeight, title.fontWeight],
    body: [body.fontSize, body.lineHeight, body.fontWeight],
    actionInk: action.color,
    actionType: [action.fontSize, action.lineHeight, action.fontWeight],
    actionHeight: actionBox.height,
    actionTextStart: action.paddingInlineStart,
    actionSpansCard: [actionBox.left, actionBox.right],
    glyphStart: Math.round((glyph.left - actionBox.left) * 2) / 2,
    rule: getComputedStyle(rescan.element(), "::after").insetInlineStart,
  }).toEqual({
    fill: resolvedColour("--color-warning-soft", "backgroundColor"),
    ink: resolvedColour("--color-on-warning", "color"),
    radius: "26px",
    padding: ["14px", "16px"],
    title: ["17px", "22px", "600"],
    body: ["15px", "20px", "400"],
    actionInk: resolvedColour("--color-accent", "color"),
    actionType: ["17px", "22px", "400"],
    actionHeight: 52,
    actionTextStart: "50px",
    actionSpansCard: [cardBox.left, cardBox.right],
    glyphStart: 18.5,
    rule: "50px",
  });
});

test("gives each folder found empty its own named warning on an iPhone", async () => {
  const { folders } = await renderFoundEmptyOnIphone();

  await folders.getByRole("button", { name: "Rescan Sample Manga" }).click();

  await expect
    .element(page.getByRole("heading", { name: "Sample Manga looks empty" }))
    .toBeVisible();
  expect(
    page
      .getByRole("status")
      .filter({ hasText: /looks empty/ })
      .elements(),
  ).toHaveLength(2);
});

test("puts the looks empty warning above the folders on an Android phone", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { folders } = await renderSettings({
    platform: "android",
    rescanFolder: FOUND_EMPTY,
  });

  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();

  await expect
    .element(page.getByRole("heading", { name: "Sample Comics looks empty" }))
    .toBeVisible();
  expect(
    comicsRow(folders)
      .getByRole("heading", { name: "Sample Comics looks empty" })
      .elements(),
  ).toHaveLength(0);
});

test("drops a folder's warning while its removal can still be undone on an iPhone", async () => {
  const { folders, warning } = await renderFoundEmptyOnIphone();

  folders
    .getByRole("button", { name: "Remove Sample Comics" })
    .element()
    .dispatchEvent(new MouseEvent("click", { bubbles: true }));

  await expect.element(warning).not.toBeInTheDocument();
});

test("heads the looks empty warning at the third level, as on other screens, on an iPhone", async () => {
  const { warning } = await renderFoundEmptyOnIphone();

  await expect
    .element(
      warning.getByRole("heading", {
        level: 3,
        name: "Sample Comics looks empty",
      }),
    )
    .toBeVisible();
});

test("turns the iPhone warning into an alert that tries removing the books again without asking", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("ios");
  const results = [REMOVAL_FAILED, BOOKS_REMOVED];
  const removedFrom: FolderId[] = [];
  const { folders, dialog } = await renderSettings({
    platform: "ios",
    rescanFolder: FOUND_EMPTY,
    removeFolderBooks: (id) => {
      removedFrom.push(id);
      return (results.shift() ?? BOOKS_REMOVED)(id);
    },
  });
  await folders.getByRole("button", { name: "Rescan Sample Comics" }).click();
  await page.getByRole("button", { name: "Remove its books" }).click();
  await dialog.getByRole("button", { name: "Remove 342 books" }).click();
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "Couldn’t remove the books" });
  await expect
    .element(
      alert.getByRole("heading", {
        level: 3,
        name: "Couldn’t remove the books",
      }),
    )
    .toBeVisible();
  expect({
    isAboveFolders: isBefore(alert.element(), folders.element()),
    icon: alert
      .element()
      .querySelector("[data-icon]")
      ?.getAttribute("data-icon"),
  }).toEqual({
    isAboveFolders: true,
    icon: "circle-alert",
  });

  await alert.getByRole("button", { name: "Try again" }).click();

  await expect.poll(() => removedFrom).toEqual([COMICS.id, COMICS.id]);
  expect(dialog.elements()).toEqual([]);
});

test("sets the Android home folder as a flush row with a bare 24px icon, a monospace path and no Rescan", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { home } = await renderSettings({ platform: "android" });
  const title = home.getByRole("heading", { name: "Home folder" });
  await expect.element(title).toBeVisible();

  const row = home.element().querySelector("div");
  const icon = home.element().querySelector("[data-icon=hard-drive]");
  const path = home.element().querySelector("code");

  expect(home.element().querySelector("svg")).toBeNull();
  expect(icon?.getBoundingClientRect().width).toBeCloseTo(24, 0);
  expect(icon?.getBoundingClientRect().left).toBeCloseTo(
    (row?.getBoundingClientRect().left ?? 0) + 16,
    0,
  );
  expect(title.element().getBoundingClientRect().left).toBeCloseTo(
    (row?.getBoundingClientRect().left ?? 0) + 56,
    0,
  );
  expect(path ? getComputedStyle(path).fontFamily : "").toContain("mono");
  expect(path ? getComputedStyle(path).fontSize : "").toBe("14px");
  await expect
    .element(home.getByRole("button", { name: "Rescan Omnileaf" }))
    .not.toBeInTheDocument();
});

test("sets the Android home folder hint in 14px type with 16px of padding", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { home } = await renderSettings({ platform: "android" });

  const hint = home.getByText(/^Progress, settings and backups/);
  await expect.element(hint).toBeVisible();
  const style = getComputedStyle(hint.element());

  expect([style.fontSize, style.lineHeight, style.paddingLeft]).toEqual([
    "14px",
    "20px",
    "16px",
  ]);
});

test("sets the Android Folders heading 44px tall and draws each folder with bare Material icons", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { folders } = await renderSettings({ platform: "android" });
  const heading = folders.getByRole("heading", { name: "Folders" });
  await expect.element(heading).toBeVisible();

  const row = comicsRow(folders).element();

  expect(heading.element().getBoundingClientRect().height).toBeCloseTo(44, 0);
  expect(row.querySelector("svg")).toBeNull();
  expect(row.querySelector("[data-icon=folder]")).not.toBeNull();
  expect(row.querySelector("[data-icon=refresh-cw]")).not.toBeNull();
  expect(row.querySelector("[data-icon=folder-minus]")).not.toBeNull();
  expect(
    folders.element().querySelector("[data-icon=plus]")?.getBoundingClientRect()
      .width,
  ).toBeCloseTo(24, 0);
});

test("keeps the Android tonal circle tile on the home folder at tablet width", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(ANDROID_TABLET_WIDTH, 1024);
  followCorePlatform("android");
  const { home } = await renderSettings({ platform: "android" });
  await expect
    .element(home.getByRole("heading", { name: "Home folder" }))
    .toBeVisible();

  const tile = home.element().querySelector("span[aria-hidden=true]");
  const style = tile ? getComputedStyle(tile) : undefined;

  expect(tile?.querySelector("[data-icon=hard-drive]")).not.toBeNull();
  expect(style?.borderRadius).not.toBe("0px");
  expect(style?.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(style?.borderTopColor).toBe("rgba(0, 0, 0, 0)");
});

test("draws the Add a folder row's plus in the muted ink under an ink label on an Android phone", async () => {
  serveFolders([HOME, COMICS]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  const { folders } = await renderSettings({ platform: "android" });

  const add = folders.getByRole("button", { name: "Add a folder" });
  await expect.element(add).toBeVisible();
  const plus = add.element().querySelector("[data-icon=plus]");

  expect(getComputedStyle(plus ?? document.body).color).toBe(
    resolvedColour("--color-muted", "color"),
  );
  expect(getComputedStyle(add.element()).color).toBe(
    resolvedColour("--color-foreground", "color"),
  );
});

const NONE_LINKED = "No folders linked. Add one to fill your library.";

test("sets No folders linked in the muted body medium role on an Android phone", async () => {
  serveFolders([HOME]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("android");
  const { folders } = await renderSettings({ platform: "android" });
  const none = folders.getByText(NONE_LINKED);
  await expect.element(none).toBeVisible();

  const style = getComputedStyle(none.element());

  expect([
    style.fontSize,
    style.lineHeight,
    style.letterSpacing,
    style.color,
  ]).toEqual([
    "14px",
    "20px",
    "0.25px",
    resolvedColour("--color-muted", "color"),
  ]);
});

test("keeps No folders linked in the body ink on an iPhone", async () => {
  serveFolders([HOME]);
  await page.viewport(390, 844);
  document.documentElement.dataset.theme = "light";
  followCorePlatform("ios");
  const { folders } = await renderSettings({ platform: "ios" });
  const none = folders.getByText(NONE_LINKED);
  await expect.element(none).toBeVisible();

  expect(getComputedStyle(none.element()).color).toBe(
    resolvedColour("--color-foreground", "color"),
  );
});

test("gives the removed names and that their files stay lines of their own, with Undo under them, on an Android phone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { removeFolder } = removingFrom(library);
  const { folders, toasts } = await renderSettings({
    removeFolder,
    platform: "android",
  });

  await removeComicsThenManga(folders);

  const shared = toasts.getByRole("listitem").filter({ hasText: "2 removed" });
  await expect.element(shared).toBeVisible();
  const names = shared.getByText("Sample Comics and Sample Manga", {
    exact: true,
  });
  const filesStay = shared.getByText("Their files stay where they are.", {
    exact: true,
  });
  const undo = shared.getByRole("button", { name: "Undo" });
  await expect.element(names).toBeVisible();
  await expect.element(filesStay).toBeVisible();
  const namesBox = names.element().getBoundingClientRect();
  const filesStayBox = filesStay.element().getBoundingClientRect();

  expect(filesStayBox.top).toBeGreaterThanOrEqual(namesBox.bottom);
  expect(undo.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    filesStayBox.bottom,
  );
});

test("keeps a single removal's Undo beside its two lines on an Android phone", async () => {
  const library = [HOME, COMICS, MANGA];
  serveFolders(library);
  await page.viewport(390, 844);
  followCorePlatform("android");
  const { removeFolder } = removingFrom(library);
  const { folders, toasts } = await renderSettings({
    removeFolder,
    platform: "android",
  });

  await folders.getByRole("button", { name: "Remove Sample Comics" }).click();

  const notice = toasts
    .getByRole("listitem")
    .filter({ hasText: "Sample Comics removed" });
  await expect.element(notice).toBeVisible();
  const filesStay = notice
    .getByText("Its books left your library. Its files stay where they are.", {
      exact: true,
    })
    .element()
    .getBoundingClientRect();
  expect(
    notice
      .getByRole("button", { name: "Undo" })
      .element()
      .getBoundingClientRect().top,
  ).toBeLessThan(filesStay.bottom);
});
