import { expect, test } from "vitest";

import type { LibraryFilter, SystemContrast } from "#lib/ipc/bindings.ts";
import type { FakeBackend } from "#lib/ipc/fake-backend.ts";
import { NEW_LIBRARY_LISTING } from "#lib/library/library-listing.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { isHeldSampleArt, sampleArt } from "./sample-art.ts";
import { STAND_IN_SCREENSHOT } from "./sample-screenshot.ts";
import { LONG_TITLE, sampleBookId, sampleSeriesId } from "./sample-library.ts";

async function listedBy(
  backend: Pick<FakeBackend, "librarySearch">,
  search: Parameters<FakeBackend["librarySearch"]>[1],
) {
  const page = await backend.librarySearch(null, search, "reasons");
  return { ...page, series: page.series.map((found) => found.series) };
}

const EVERYTHING: LibraryFilter = NEW_LIBRARY_LISTING.filter;
const WHOLE_LIBRARY = 21;

function backendFor(search = "") {
  return sampleBackend(scenarioFrom(new URLSearchParams(search)), {
    emit: () => undefined,
  });
}

function harbourSearch() {
  return { text: "harbour", filter: EVERYTHING };
}

async function chapterTitlesFound(backend: FakeBackend): Promise<string[]> {
  const found = await backend.librarySearchChapters(harbourSearch(), null);
  return found.hits.map(({ seriesTitle, title }) => `${seriesTitle}: ${title}`);
}

test("answers no wallpaper colours until asked for a swatch", async () => {
  expect(await backendFor().wallpaperColours()).toBeNull();
  expect(await backendFor("?wallpaper=sideways").wallpaperColours()).toBeNull();
});

test("answers a swatch for the light and dark theme when asked", async () => {
  const swatch = await backendFor("?wallpaper=swatch").wallpaperColours();

  expect(Object.keys(swatch?.light ?? {})).toHaveLength(19);
  expect(Object.keys(swatch?.dark ?? {})).toHaveLength(19);
  expect(swatch?.light.surface).toBeGreaterThan(swatch?.dark.surface ?? 0);
  expect(swatch?.light.primary).not.toBe(swatch?.dark.primary);
});

test("lets the phone's clock follow the language until asked for another", async () => {
  expect(await backendFor().systemClock()).toBe("followsLanguage");
  expect(await backendFor("?clock=sideways").systemClock()).toBe(
    "followsLanguage",
  );
});

test("answers a 24-hour or a 12-hour phone clock when asked", async () => {
  expect(await backendFor("?clock=24h").systemClock()).toBe("twentyFourHour");
  expect(await backendFor("?clock=12h").systemClock()).toBe("twelveHour");
});

test("links one healthy folder and no scans until asked for folders in trouble", async () => {
  const backend = backendFor();

  const { folders } = await backend.libraryFolders(null);

  expect(folders.map(({ name }) => name)).toEqual([
    "Omnileaf",
    "Sample Comics",
  ]);
  expect(await backend.libraryFolderScans()).toEqual([]);
});

test("links a folder that looks empty and starts adding one still being counted when asked", async () => {
  const backend = backendFor("?folders=trouble");

  const { folders } = await backend.libraryFolders(null);
  const scans = await backend.libraryFolderScans();

  expect(folders.map(({ name, kind }) => [name, kind])).toEqual([
    ["Omnileaf", "home"],
    ["Sample Comics", "linked"],
    ["Sample Archive", "linked"],
  ]);
  expect(folders[2]?.isAvailable).toBe(false);
  expect(scans).toHaveLength(2);
  expect(scans[0]?.task).toMatchObject({
    kind: "rescanning",
    folder: folders[2]?.id,
    step: { kind: "finished", result: { outcome: { kind: "foundEmpty" } } },
  });
  expect(scans[1]?.task).toMatchObject({
    kind: "adding",
    beingAdded: { name: "Sample Weekly", location: "/media/Sample Weekly" },
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  });
});

test("holds the library as it is while searching for harbour finds nothing of its own", async () => {
  const backend = backendFor();

  expect(await backend.librarySeriesCount(EVERYTHING)).toBe(WHOLE_LIBRARY);
  expect(await backend.librarySearchCount(harbourSearch())).toBe(0);
  expect(await chapterTitlesFound(backend)).toEqual([
    expect.stringMatching(/Arrival at the Harbour Gate$/u),
    "Sample Series 11: Chapter 147 · Fog over the Harbour",
    "Sample Series 11: Chapter 148 · The Harbour Gate at Night",
  ]);
});

test("finds three series and two chapter titles for harbour when asked", async () => {
  const backend = backendFor("?search=harbour");

  const series = await listedBy(backend, harbourSearch());

  expect(series.series.map(({ title }) => title)).toEqual([
    "Sample Series 01",
    LONG_TITLE,
    "The Harbour Letters",
  ]);
  expect(await backend.librarySearchCount(harbourSearch())).toBe(3);
  expect(await chapterTitlesFound(backend)).toEqual([
    "Sample Series 04: Volume 3 · The Harbour Gate at Night",
    "Sample Series 02: Volume 4 · Salt and Harbour Lights",
  ]);
});

test("still finds three series for harbour with Series 04's details from its file", async () => {
  const backend = backendFor("?search=harbour&details=file");

  expect(await backend.librarySearchCount(harbourSearch())).toBe(3);
});

test("gives The Harbour Letters three books", async () => {
  const backend = backendFor("?search=harbour");
  const found = await listedBy(backend, harbourSearch());
  const letters = found.series.find(
    ({ title }) => title === "The Harbour Letters",
  );

  expect(letters?.bookCount).toBe(3);
  expect(await backend.librarySeriesCount(EVERYTHING)).toBe(WHOLE_LIBRARY + 1);
});

test("keeps Series 04's details as the folder gives them until asked for a file's", async () => {
  const backend = backendFor();

  const details = await backend.seriesDetails(sampleSeriesId(4));

  expect(details.title).toEqual({
    fromFile: "Sample Series 04",
    source: "folderName",
    edited: null,
  });
  expect(details.tags.edited).toBeNull();
  expect(details.summary.edited).toBeNull();
});

test("answers Series 04's details from its file, with two people, an added tag and an edited summary when asked", async () => {
  const backend = backendFor("?details=file");

  const details = await backend.seriesDetails(sampleSeriesId(4));

  expect(details.title).toMatchObject({
    fromFile: "Sample Series 04 (2019 edition)",
    edited: "Sample Series 04",
  });
  expect(details.people).toEqual({
    fromFile: [
      { name: "Author A", roles: ["writer"] },
      { name: "Author C", roles: ["penciller"] },
    ],
    edited: null,
  });
  expect(details.tags.fromFile).toEqual(["Seinen", "Sea"]);
  expect(details.tags.edited).toEqual(["Seinen", "Sea", "Slice of life"]);
  expect(details.summary.edited).not.toBeNull();
  expect(details.summary.fromFile).not.toBe(details.summary.edited);
});

test("leaves the other series' details alone when asked for a file's", async () => {
  const backend = backendFor("?details=file");

  const details = await backend.seriesDetails(sampleSeriesId(1));

  expect(details.title.edited).toBeNull();
  expect(details.tags.edited).toBeNull();
});

test("hides the series of a folder found empty and lists the folder as looking empty, as the engine does", async () => {
  const before = backendFor();
  const backend = backendFor("?folders=trouble");

  const missing = await backend.missingLibraryFolders();

  expect(await before.missingLibraryFolders()).toEqual([]);
  expect(missing).toMatchObject([
    {
      folder: { name: "Sample Archive", isAvailable: false },
      problem: { kind: "looksEmpty" },
      hiddenSeries: 2,
      isShownAnyway: false,
    },
  ]);
  expect(await backend.libraryHiddenSeriesCount()).toBe(2);
  expect(await backend.librarySeriesCount(EVERYTHING)).toBe(WHOLE_LIBRARY - 2);
  expect(await backend.seriesMissingFolder(sampleSeriesId(8))).toMatchObject({
    folder: { name: "Sample Archive" },
  });
  expect(await backend.seriesMissingFolder(sampleSeriesId(1))).toBeNull();
});

test("offers no update check until asked for one, and refuses it as before", async () => {
  const backend = backendFor();

  expect((await backend.appInfo()).checksForUpdates).toBe(false);
  expect((await backend.appInfo()).version).toBe("0.1.0");
  expect(() => backend.updateStatus()).toThrow("doesn't check for updates");
  expect(await backend.whatsNew()).toEqual({ installed: null, earlier: [] });
  expect(await backend.whatsNewNotice({ kind: "notRecorded" })).toEqual({
    kind: "nothing",
  });
  expect(
    (await backendFor("?platform=android&updates=sideways").appInfo())
      .checksForUpdates,
  ).toBe(false);
});

test("offers 0.2.0 over the installed 0.1.0 and holds it until it is snoozed or skipped", async () => {
  const backend = backendFor("?platform=android&updates=available");

  expect(await backend.appInfo()).toMatchObject({
    version: "0.1.0",
    checksForUpdates: true,
  });
  const status = await backend.updateStatus();
  expect(status.isAutomatic).toBe(false);
  expect(status.release).toMatchObject({
    kind: "newer",
    version: "0.2.0",
    headline: "Series pages show Volumes, Chapters and Specials as tabs",
    notice: "shown",
  });
  expect(await backend.checkForUpdates()).toMatchObject({
    outcome: "available",
  });
  expect(await backend.updateNotices()).toEqual({
    isOn: false,
    canShow: true,
  });
  expect((await backend.snoozeUpdate("0.2.0")).release).toMatchObject({
    notice: "snoozed",
  });
  expect((await backend.skipUpdate("0.2.0")).release).toMatchObject({
    notice: "skipped",
  });
});

test("keeps the installed version's notes behind the About row without opening a sheet over the Library", async () => {
  const backend = backendFor("?platform=android&updates=available");

  expect(await backend.whatsNew()).toMatchObject({
    installed: { version: "0.1.0" },
    earlier: [],
  });
  expect(await backend.whatsNewNotice({ kind: "notRecorded" })).toEqual({
    kind: "nothing",
  });
});

test("turns the automatic check and the notices on when asked for them, and lets a person change them", async () => {
  const backend = backendFor("?platform=android&updates=notify");

  expect((await backend.updateStatus()).isAutomatic).toBe(true);
  expect(await backend.updateNotices()).toEqual({
    isOn: true,
    canShow: true,
  });
  expect((await backend.setAutomaticUpdateCheck(false)).isAutomatic).toBe(
    false,
  );
  expect(await backend.turnUpdateNoticesOff()).toBeNull();
  expect((await backend.updateNotices()).isOn).toBe(false);
  expect(await backend.turnUpdateNoticesOn()).toBe("turnedOn");
  expect((await backend.updateNotices()).isOn).toBe(true);
});

test("is the build just updated to 0.2.0 when asked for it", async () => {
  const backend = backendFor("?platform=android&updates=updated");

  expect(await backend.appInfo()).toMatchObject({
    version: "0.2.0",
    checksForUpdates: true,
  });
  expect((await backend.updateStatus()).release).toEqual({ kind: "upToDate" });
  const { installed, earlier } = await backend.whatsNew();
  expect(installed?.version).toBe("0.2.0");
  expect(installed?.entries.map(({ kind }) => kind)).toEqual([
    "feat",
    "feat",
    "feat",
    "fix",
    "fix",
  ]);
  expect(earlier.map(({ version }) => version)).toEqual(["0.1.1", "0.1.0"]);
});

test("shows the notes of the update once to a person who has not read them", async () => {
  const backend = backendFor("?platform=android&updates=updated");

  expect(await backend.whatsNewNotice({ kind: "notRecorded" })).toMatchObject({
    kind: "show",
    notes: { version: "0.2.0" },
  });
  expect(
    await backend.whatsNewNotice({ kind: "version", version: "0.1.0" }),
  ).toMatchObject({ kind: "show" });
  expect(
    await backend.whatsNewNotice({ kind: "version", version: "0.2.0" }),
  ).toEqual({ kind: "nothing" });
  expect(await backend.whatsNewNotice({ kind: "firstInstall" })).toEqual({
    kind: "record",
  });
});

const VOLUME_THREE = sampleBookId(4, 3);
const SAVED_PAGE = 14;

async function pathsOf(search: string): Promise<readonly string[]> {
  const opened = await backendFor(search).openBook(VOLUME_THREE, []);
  return opened.pages.map(({ path }) => path);
}

test("reads every page of a book until asked for a reader that fails", async () => {
  for (const search of ["", "?reader=sideways", "?reader=fine"]) {
    const paths = await pathsOf(search);

    expect(paths).toHaveLength(192);
    expect(paths.every((path) => sampleArt(path) !== undefined)).toBe(true);
    expect(paths.some((path) => isHeldSampleArt(path))).toBe(false);
  }
});

test("finds the panels each page draws when asked for a comic with panels", async () => {
  const backend = backendFor("?reader=panels");
  const opened = await backend.openBook(VOLUME_THREE, []);
  const page = opened.pages[SAVED_PAGE - 1];
  const found = await backend.pagePanels({
    path: page?.path ?? "",
    direction: "leftToRight",
  });

  expect(found).toEqual({
    kind: "panels",
    size: page?.size,
    panels: [
      { x: 60, y: 60, width: 880, height: 560 },
      { x: 60, y: 660, width: 420, height: 420 },
      { x: 520, y: 660, width: 420, height: 420 },
      { x: 60, y: 1120, width: 880, height: 320 },
    ],
  });
});

test("reads the panels of a row from the right in a book read from the right", async () => {
  const backend = backendFor("?reader=panels");
  const opened = await backend.openBook(VOLUME_THREE, []);
  const found = await backend.pagePanels({
    path: opened.pages[0]?.path ?? "",
    direction: "rightToLeft",
  });

  expect(found).toMatchObject({
    panels: [{ x: 60 }, { x: 520 }, { x: 60 }, { x: 60 }],
  });
});

test("scans two pages into each picture when asked for spreads", async () => {
  const opened = await backendFor("?reader=spreads").openBook(VOLUME_THREE, []);
  const page = opened.pages[SAVED_PAGE - 1];
  const art = sampleArt(page?.path ?? "");

  expect(page?.size).toEqual({ width: 2000, height: 1500 });
  expect(art).toContain('viewBox="0 0 2000 1500"');
  expect(sampleArt(page?.thumbnail ?? "")).toBe(art);
});

test("fails to read only the page the book opens on when asked for a failing page", async () => {
  const backend = backendFor("?reader=page-fails");
  const opened = await backend.openBook(VOLUME_THREE, []);
  const failing = opened.pages.filter(
    ({ path }) => sampleArt(path) === undefined,
  );

  expect(opened.startPage).toBe(SAVED_PAGE - 1);
  expect(failing.map(({ path }) => path)).toEqual([
    opened.pages[SAVED_PAGE - 1]?.path,
  ]);
  expect(failing[0]?.path).toContain("unreadable-");
  expect(isHeldSampleArt(failing[0]?.path ?? "")).toBe(false);
  expect(
    sampleArt(opened.pages[SAVED_PAGE - 1]?.thumbnail ?? ""),
  ).not.toBeUndefined();
});

test("holds the read of the page the book opens on open when asked for a slow page", async () => {
  const opened = await backendFor("?reader=page-held").openBook(
    VOLUME_THREE,
    [],
  );
  const held = opened.pages.filter(({ path }) => isHeldSampleArt(path));

  expect(held.map(({ path }) => path)).toEqual([
    opened.pages[SAVED_PAGE - 1]?.path,
  ]);
  expect(sampleArt(held[0]?.path ?? "")).toBeUndefined();
  expect(
    sampleArt(opened.pages[SAVED_PAGE - 1]?.thumbnail ?? ""),
  ).not.toBeUndefined();
});

test("opens no book when asked for a reader whose open fails, though its books are listed as present", async () => {
  const backend = backendFor("?reader=open-fails");

  expect(() => backend.openBook(VOLUME_THREE, [])).toThrow("couldn't be read");
  const { books } = await backend.seriesBooks(
    sampleSeriesId(4),
    { shown: "all", direction: "ascending" },
    null,
  );
  expect(books[2]?.file).toEqual({ kind: "present" });
});

const SETTLED_MS = 20;

async function stillRunning(asked: Promise<unknown>): Promise<boolean> {
  const winner = await Promise.race([
    asked.then(() => "ended"),
    new Promise<string>((later) => {
      setTimeout(() => {
        later("running");
      }, SETTLED_MS);
    }),
  ]);
  return winner === "running";
}

test("counts one folder that is being added and holds still, when asked for a folder being counted", async () => {
  const backend = backendFor("?folders=counting");
  const { folders } = await backend.libraryFolders(null);
  const scans = await backend.libraryFolderScans();

  expect(folders.map(({ name }) => name)).toEqual([
    "Omnileaf",
    "Sample Comics",
  ]);
  expect(scans).toHaveLength(1);
  expect(scans[0]?.task).toMatchObject({
    kind: "adding",
    beingAdded: { name: "Sample Weekly" },
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  });
  expect(await backend.libraryFolderScans()).toEqual(scans);
});

test("counts further on when asked for a folder counted to 120", async () => {
  const [scan] = await backendFor(
    "?folders=counting-further",
  ).libraryFolderScans();

  expect(scan?.task).toMatchObject({
    step: { kind: "running", count: { stage: "finding", found: 120 } },
  });
});

test("leaves the folder being counted out of the linked ones, where it is already linked", async () => {
  const backend = backendFor("?content=designs-first-launch&folders=counting");
  const { folders } = await backend.libraryFolders(null);
  const [scan] = await backend.libraryFolderScans();

  expect(folders.map(({ name }) => name)).toEqual(["Omnileaf", "Manga"]);
  expect(scan?.task).toMatchObject({
    beingAdded: { name: "Comics", location: "Internal storage › Comics" },
  });
  expect(
    (
      await backendFor("?content=designs&folders=counting").libraryFolders(null)
    ).folders.map(({ name }) => name),
  ).toEqual(["Omnileaf", "Comics", "Books"]);
});

test("links a folder that cannot be read, says why and starts no scan when asked for an unreadable folder", async () => {
  const backend = backendFor("?content=designs&folders=unreadable");
  const { folders } = await backend.libraryFolders(null);

  expect(folders.map(({ name, isAvailable }) => [name, isAvailable])).toEqual([
    ["Omnileaf", true],
    ["Manga", true],
    ["Comics", true],
    ["Books", true],
    ["Old comics", false],
  ]);
  expect(await backend.libraryFolderScans()).toEqual([]);
  expect(await backend.missingLibraryFolders()).toMatchObject([
    {
      folder: { name: "Old comics" },
      problem: { kind: "lostAccess" },
      hiddenSeries: 0,
    },
  ]);
  expect(await backend.libraryHiddenSeriesCount()).toBe(0);
});

test("lets an unknown folder state link the one healthy folder as before", async () => {
  const { folders } =
    await backendFor("?folders=sideways").libraryFolders(null);

  expect(folders).toHaveLength(2);
});

test("reads a moved home folder at once, until asked to hold it counting", async () => {
  const home = (await backendFor().libraryFolders(null)).folders[0]?.id ?? "";

  expect(
    await stillRunning(
      backendFor().rescanLibraryFolder(home, "never") as Promise<unknown>,
    ),
  ).toBe(false);
  const held = backendFor("?homeread=counting");
  const asked = held.rescanLibraryFolder(home, "never");

  expect(await stillRunning(asked as Promise<unknown>)).toBe(true);
  expect((await held.libraryFolderScans())[0]?.task).toMatchObject({
    kind: "rescanning",
    folder: home,
    step: { kind: "running", count: { stage: "finding", found: 38 } },
  });
});

test("keeps the home folder's long path in the designs' long-home-path variant only", async () => {
  const path = async (search: string) =>
    (await backendFor(search).libraryFolders(null)).folders[0]?.location;

  expect(await path("?platform=android&content=designs")).toBe(
    "Internal storage › Documents › Omnileaf",
  );
  expect(await path("?platform=android&content=designs-long-home-path")).toBe(
    "SD card › Backups › Reading › Omnileaf library (moved from the old phone)",
  );
});

test("leaves every new state off unless asked, and takes an unknown value for the default", () => {
  const off = {
    updates: "none",
    shownMissing: "hidden",
    reader: "fine",
    homeRead: "done",
    folders: "healthy",
    hidden: "none",
    build: "development",
    capture: "unavailable",
    reducesTransparency: false,
    systemContrast: "unreported",
  };

  expect(scenarioFrom(new URLSearchParams())).toMatchObject(off);
  expect(
    scenarioFrom(
      new URLSearchParams(
        "?platform=android&updates=x&shownmissing=x&reader=x&homeread=x&folders=x&hidden=x&build=x&capture=x&systemcontrast=x",
      ),
    ),
  ).toMatchObject(off);
});

test("holds a strip book's page open like any other page", async () => {
  const strips = backendFor("?reader=page-held");
  const opened = await strips.openBook(sampleBookId(20, 12), []);
  const held = opened.pages.filter(({ path }) => isHeldSampleArt(path));

  expect(held.map(({ path }) => path)).toEqual([
    opened.pages[opened.startPage]?.path,
  ]);
  expect(held[0]?.path.startsWith("strips/held-")).toBe(true);
  expect(isHeldSampleArt("elsewhere/held-1")).toBe(false);
});

test("offers no update check on a platform without the feature, whatever the address asks", async () => {
  for (const platform of ["linux", "windows", "macos", "ios"]) {
    const backend = backendFor(`?platform=${platform}&updates=available`);

    expect((await backend.appInfo()).checksForUpdates).toBe(false);
    expect(() => backend.updateStatus()).toThrow("doesn't check for updates");
  }
  expect(
    (await backendFor("?platform=android&updates=available").appInfo())
      .checksForUpdates,
  ).toBe(true);
});

test("allows notices once a person turns them on", async () => {
  const backend = backendFor("?platform=android&updates=available");

  expect(await backend.notificationAccess()).toBe("notAsked");
  expect(await backend.turnUpdateNoticesOn()).toBe("turnedOn");
  expect(await backend.updateNotices()).toEqual({
    isOn: true,
    canShow: true,
  });
  expect(await backend.notificationAccess()).toBe("allowed");
});

test("allows notifications once a person is asked for them on their own", async () => {
  const backend = backendFor("?platform=android");

  expect(await backend.notificationAccess()).toBe("notAsked");
  expect(await backend.askForNotifications()).toBe("allowed");
  expect(await backend.notificationAccess()).toBe("allowed");
});

test("reports a development build unless asked for a shipped one", async () => {
  expect((await backendFor().appInfo()).isDevelopmentBuild).toBe(true);
  expect(
    (await backendFor("?build=sideways").appInfo()).isDevelopmentBuild,
  ).toBe(true);
  expect(
    (await backendFor("?platform=android&build=release").appInfo())
      .isDevelopmentBuild,
  ).toBe(false);
});

test("is a build its store updated to 0.2.0, with the notes and no update check of its own, when asked for it", async () => {
  const backend = backendFor("?platform=android&updates=store-updated");
  const { installed, earlier } = await backend.whatsNew();

  expect(await backend.appInfo()).toMatchObject({
    version: "0.2.0",
    checksForUpdates: false,
  });
  expect(installed?.version).toBe("0.2.0");
  expect(earlier.map(({ version }) => version)).toEqual(["0.1.1", "0.1.0"]);
  expect(() => backend.updateStatus()).toThrow("doesn't check for updates");
  expect(await backend.whatsNewNotice({ kind: "notRecorded" })).toMatchObject({
    kind: "show",
    notes: { version: "0.2.0" },
  });
});

test("counts one folder Android is importing with nothing queued after it, when asked for one import", async () => {
  const backend = backendFor(
    "?platform=android&content=designs-first-launch&folders=importing-one",
  );
  const { folders } = await backend.libraryFolders(null);
  const scans = await backend.libraryFolderScans();

  expect(folders.map(({ name }) => name)).toEqual(["Omnileaf", "Manga"]);
  expect(scans.map(({ task }) => task)).toMatchObject([
    {
      kind: "importing",
      beingAdded: { name: "Comics", location: "Internal storage › Comics" },
      folder: null,
      step: { kind: "running", count: { stage: "finding", found: 38 } },
    },
  ]);
  expect(await backend.libraryFolderScans()).toEqual(scans);
});

test("counts the first folder of a library that is still empty, when asked for one import", async () => {
  const backend = backendFor(
    "?platform=android&content=designs-first-launch&library=empty&folders=importing-one",
  );
  const { folders } = await backend.libraryFolders(null);

  expect(folders.map(({ kind }) => kind)).toEqual(["home"]);
  expect(
    (await backend.libraryFolderScans()).map(({ task }) => task),
  ).toMatchObject([
    {
      kind: "importing",
      beingAdded: { name: "Comics", location: "Internal storage › Comics" },
      step: { kind: "running", count: { stage: "finding", found: 38 } },
    },
  ]);
});

test("counts the one import further on when asked for an import counted to 120", async () => {
  const scans = await backendFor(
    "?platform=android&content=designs-first-launch&folders=importing-further",
  ).libraryFolderScans();

  expect(scans.map(({ task }) => task)).toMatchObject([
    {
      kind: "importing",
      step: { kind: "running", count: { stage: "finding", found: 120 } },
    },
  ]);
});

test("imports one folder beside a folder found empty, hiding that folder's series as the engine does", async () => {
  const backend = backendFor(
    "?platform=android&content=designs-settings-folders&folders=importing-beside-empty",
  );
  const { folders } = await backend.libraryFolders(null);
  const scans = await backend.libraryFolderScans();

  expect(folders.map(({ name, isAvailable }) => [name, isAvailable])).toEqual([
    ["Omnileaf", true],
    ["Comics", true],
    ["Old comics", false],
  ]);
  expect(scans.map(({ task }) => task)).toMatchObject([
    {
      kind: "rescanning",
      folder: folders[2]?.id,
      step: { kind: "finished", result: { outcome: { kind: "foundEmpty" } } },
    },
    {
      kind: "importing",
      beingAdded: { name: "Manga", location: "SD card › Manga" },
      folder: null,
      step: { kind: "running", count: { stage: "finding", found: 38 } },
    },
  ]);
  expect(
    (await backend.missingLibraryFolders()).map(({ folder, problem }) => [
      folder.name,
      problem.kind,
    ]),
  ).toEqual([["Old comics", "looksEmpty"]]);
  expect(await backend.libraryHiddenSeriesCount()).toBe(
    await backendFor(
      "?platform=android&content=designs-settings-folders&folders=trouble",
    ).libraryHiddenSeriesCount(),
  );
});

test("keeps a desktop's add for the counting folder in the trouble state, as before", async () => {
  const [, counting] = await backendFor(
    "?platform=android&content=designs-settings-folders&folders=trouble",
  ).libraryFolderScans();

  expect(counting?.task.kind).toBe("adding");
});

const FRAME_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const OTHER_FRAME_ID = "1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const THIRD_FRAME_ID = "2a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const REPORT_TIME = { day: 20_742, secondOfDay: 52_000 };

async function captureFails(
  backend: FakeBackend,
  id = FRAME_ID,
): Promise<unknown> {
  try {
    await backend.captureProblemReportScreenshot(id);
    return undefined;
  } catch (error) {
    return error;
  }
}

async function saveFails(
  backend: FakeBackend,
  id = FRAME_ID,
): Promise<unknown> {
  try {
    await backend.saveProblemReportWithScreenshot(REPORT_TIME, id);
    return undefined;
  } catch (error) {
    return error;
  }
}

async function pictureSize(png: string) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
}

test("refuses a report's screenshot and its save as before unless asked for the stand-in", async () => {
  const backend = backendFor("?platform=android");
  await backend.setScreenshotMode(true);

  expect(await captureFails(backend)).toMatchObject({
    error: {
      code: "internal",
      message: "report screenshots need the Android app",
    },
  });
  expect(await saveFails(backend)).toMatchObject({
    error: {
      code: "reportNotSaved",
      message: "no saved screenshot is available",
    },
  });
});

test("refuses the stand-in on any platform but Android, whatever the address asks", async () => {
  for (const platform of ["linux", "windows", "macos", "ios"]) {
    const backend = backendFor(`?platform=${platform}&capture=stand-in`);
    await backend.setScreenshotMode(true);

    expect(await captureFails(backend)).toMatchObject({
      error: { message: "report screenshots need the Android app" },
    });
  }
});

test("takes the stand-in only in Screenshot mode and for a well-formed picture, as Android does", async () => {
  const backend = backendFor("?platform=android&capture=stand-in");

  expect(await captureFails(backend)).toMatchObject({
    error: { code: "internal", message: "report screenshot is unavailable" },
  });
  await backend.setScreenshotMode(true);
  expect(await captureFails(backend, "not-a-picture")).toMatchObject({
    error: { code: "internal", message: "invalid report screenshot frame" },
  });
  expect(await captureFails(backend)).toBeUndefined();
});

test("hands over a stand-in PNG the size of a phone's capture", async () => {
  const backend = backendFor("?platform=android&capture=stand-in");
  await backend.setScreenshotMode(true);

  const png = await backend.captureProblemReportScreenshot(FRAME_ID);

  expect(STAND_IN_SCREENSHOT).toEqual({ width: 473, height: 1002 });
  expect(await pictureSize(png)).toEqual(STAND_IN_SCREENSHOT);
});

test("saves a report with a kept stand-in to Downloads as an archive, and refuses one discarded or forgotten", async () => {
  const backend = backendFor("?platform=android&capture=stand-in");
  await backend.setScreenshotMode(true);
  await backend.captureProblemReportScreenshot(FRAME_ID);

  expect(
    await backend.saveProblemReportWithScreenshot(REPORT_TIME, FRAME_ID),
  ).toEqual({
    place: { kind: "folder", folder: "Downloads" },
    file: "omnileaf-report-2026-10-16-142507.zip",
  });
  await backend.discardProblemReportScreenshot(FRAME_ID);
  expect(await saveFails(backend)).toMatchObject({
    error: {
      code: "reportNotSaved",
      message: "the report screenshot is no longer available",
    },
  });
  await backend.captureProblemReportScreenshot(FRAME_ID);
  await backend.captureProblemReportScreenshot(OTHER_FRAME_ID);
  await backend.captureProblemReportScreenshot(THIRD_FRAME_ID);
  expect(await saveFails(backend, FRAME_ID)).toMatchObject({
    error: { code: "reportNotSaved" },
  });
  expect(await saveFails(backend, OTHER_FRAME_ID)).toBeUndefined();
  expect(await saveFails(backend, THIRD_FRAME_ID)).toBeUndefined();
});

function contrastsReported(search: string): SystemContrast[] {
  const reported: SystemContrast[] = [];
  void backendFor(search).watchSystemContrast({
    send: (contrast) => {
      reported.push(contrast);
      return Promise.resolve();
    },
  });
  return reported;
}

test("reports Reduce Transparency when asked, on iOS only", () => {
  const reportedBy = (search: string): boolean[] => {
    const reported: boolean[] = [];
    void backendFor(search).watchSystemReducedTransparency({
      send: (isReduced) => {
        reported.push(isReduced);
        return Promise.resolve();
      },
    });
    return reported;
  };

  expect(reportedBy("?platform=ios&transparency=reduced")).toEqual([true]);
  expect(reportedBy("?platform=ios")).toEqual([]);
  expect(reportedBy("?platform=windows&transparency=reduced")).toEqual([]);
});

test("reports no system contrast until asked, as before", () => {
  expect(contrastsReported("?platform=android")).toEqual([]);
});

test("reports each contrast level Android has when asked, on Android only", () => {
  for (const level of ["standard", "medium", "high"] as const) {
    expect(
      contrastsReported(`?platform=android&systemcontrast=${level}`),
    ).toEqual([level]);
    expect(
      contrastsReported(`?platform=linux&systemcontrast=${level}`),
    ).toEqual([]);
  }
});
