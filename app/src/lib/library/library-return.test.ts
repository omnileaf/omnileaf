import { expect, test, vi } from "vitest";

import { DEFAULT_LIBRARY_VIEW } from "#lib/ipc/bindings.ts";

import { NEW_ADULT_CONTENT } from "./adult-content";
import {
  KeptSections,
  type LibraryScreen,
  LibraryReturn,
} from "./library-return";
import { NEW_LIBRARY_LISTING, NO_FILTER_CHOICES } from "./library-listing";
import { arrangedTabs, NEW_LIBRARY_TABS } from "./library-tabs";

function screenDrawn(usesStandIns: boolean): LibraryScreen {
  return {
    listing: NEW_LIBRARY_LISTING,
    view: DEFAULT_LIBRARY_VIEW,
    adultContent: NEW_ADULT_CONTENT,
    categories: [],
    tabs: NEW_LIBRARY_TABS,
    filterChoices: NO_FILTER_CHOICES,
    folders: [],
    writers: [],
    missingFolders: [],
    hiddenSeries: 0,
    keepsLabels: false,
    keepsDetailEdits: false,
    pages: {
      basis: NEW_LIBRARY_LISTING,
      chosen: "all",
      pages: [],
      scroll: new Map(),
    },
    unfilteredCounts: {},
    groups: [],
    continueRow: undefined,
    usesStandIns,
  };
}

const HIDING_ADULT = {
  ...NEW_LIBRARY_LISTING,
  filter: { ...NEW_LIBRARY_LISTING.filter, adult: "hide" },
} as const;

const KEPT_GROUP = {
  series: { items: [], next: null },
  count: 3,
  wasNear: true,
};
const KEPT_ROW = { items: [], next: null };

const LIBRARY_PATH = "/";

function libraryLeft(usesStandIns = false): LibraryReturn {
  const library = new LibraryReturn(LIBRARY_PATH);
  library.keep(screenDrawn(usesStandIns));
  return library;
}

test("gives back the Library as it was left", () => {
  const library = new LibraryReturn(LIBRARY_PATH);
  const left = screenDrawn(false);

  library.keep(left);

  expect(library.screen).toBe(left);
});

test("knows the Library was left once it has been, even with nothing kept", () => {
  const library = new LibraryReturn(LIBRARY_PATH);
  const before = library.wasLeft;

  library.keep(undefined);

  expect([before, library.wasLeft]).toEqual([false, true]);
});

test("keeps the Library while its tabs stay as they were", () => {
  const library = libraryLeft();

  library.forgetUnlessTabsAre(arrangedTabs(NEW_LIBRARY_TABS, []));

  expect(library.screen).toBeDefined();
});

test("forgets the Library once its tabs are arranged differently", () => {
  const library = libraryLeft();

  library.forgetUnlessTabsAre(
    arrangedTabs(
      NEW_LIBRARY_TABS.map((tab) => ({ ...tab, isHidden: true })),
      [],
    ),
  );

  expect(library.screen).toBeUndefined();
});

test("keeps the Library while stand-ins stay as they were", () => {
  const library = libraryLeft(true);

  library.forgetUnlessDrawnWith(true);

  expect(library.screen).toBeDefined();
});

test("forgets the Library once stand-ins are turned on, and gives nothing back once they are off again", () => {
  const library = libraryLeft(false);

  library.forgetUnlessDrawnWith(true);
  library.forgetUnlessDrawnWith(false);

  expect(library.screen).toBeUndefined();
});

test("forgets the Library drawn with stand-ins once they are off", () => {
  const library = libraryLeft(true);

  library.forgetUnlessDrawnWith(false);

  expect(library.screen).toBeUndefined();
});

test("forgets the Library drawn without stand-ins once they are on, though its listing already hid 18+ series", () => {
  const library = new LibraryReturn(LIBRARY_PATH);
  library.keep({
    ...screenDrawn(false),
    listing: HIDING_ADULT,
    pages: { ...screenDrawn(false).pages, basis: HIDING_ADULT },
  });

  library.forgetUnlessDrawnWith(true);

  expect(library.screen).toBeUndefined();
});

test("forgets the Library once Quick open chooses another listing", () => {
  const library = libraryLeft();

  library.forgetForChosenListing();

  expect(library.screen).toBeUndefined();
});

type Made = (asked: string) => string;

for (const { change, forgetting } of [
  {
    change: "a folder is removed",
    forgetting: (library: LibraryReturn, made: Made) =>
      library.forgettingOnFolderRemoval(made),
  },
  {
    change: "18+ content is chosen",
    forgetting: (library: LibraryReturn, made: Made) =>
      library.forgettingOnAdultContentChange(made),
  },
  {
    change: "a found library is used",
    forgetting: (library: LibraryReturn, made: Made) =>
      library.forgettingOnFoundLibraryUse(made),
  },
  {
    change: "the home folder is moved",
    forgetting: (library: LibraryReturn, made: Made) =>
      library.forgettingOnHomeFolderMove(made),
  },
]) {
  test(`forgets the Library before ${change}, and makes the change`, () => {
    const library = libraryLeft();
    const made = vi.fn((asked: string) => `made ${asked}`);

    const answer = forgetting(library, made)("it");

    expect([answer, library.screen]).toEqual(["made it", undefined]);
  });
}

test("lets a copy of the Library show only while what it showed is kept", () => {
  const library = libraryLeft();
  const whileKept = library.comesBackAsCopied(LIBRARY_PATH);

  library.forgetForChosenListing();

  expect([whileKept, library.comesBackAsCopied(LIBRARY_PATH)]).toEqual([
    true,
    false,
  ]);
});

test("lets a copy of any other screen show though nothing of the Library is kept", () => {
  const library = new LibraryReturn(LIBRARY_PATH);

  expect(library.comesBackAsCopied("/history")).toBe(true);
});

test("tells the Library comes back as it was left only while what it showed is kept", () => {
  const library = libraryLeft();
  const whileKept = library.comesBackAsLeft(LIBRARY_PATH);

  library.forgetForChosenListing();

  expect([whileKept, library.comesBackAsLeft(LIBRARY_PATH)]).toEqual([
    true,
    false,
  ]);
});

test("tells no other screen comes back as it was left", () => {
  const library = libraryLeft();

  expect(library.comesBackAsLeft("/history")).toBe(false);
});

test("gives each kept section to the first that asks for it only", () => {
  const sections = new KeptSections({
    ...screenDrawn(false),
    groups: [{ key: "writer:Author A", group: KEPT_GROUP }],
    continueRow: KEPT_ROW,
  });

  const first = [
    sections.takeGroup("writer:Author A"),
    sections.takeContinueRow(),
  ];
  const again = [
    sections.takeGroup("writer:Author A"),
    sections.takeContinueRow(),
  ];

  expect([first, again]).toEqual([
    [KEPT_GROUP, KEPT_ROW],
    [undefined, undefined],
  ]);
});
