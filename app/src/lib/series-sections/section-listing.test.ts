import { describe, expect, test } from "vitest";

import type { BookSection, SeriesBookListing } from "#lib/ipc/bindings.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";

import {
  firstDirection,
  hasSectionHeading,
  type SectionScreen,
  sectionListing,
  sectionTabs,
  sectionView,
  shownSection,
} from "./section-listing";

const LINUX_WINDOW: SectionScreen = {
  platform: "linux",
  width: "expanded",
  isTablet: false,
  isIpad: false,
};
const MACOS_WINDOW: SectionScreen = {
  platform: "macos",
  width: "expanded",
  isTablet: false,
  isIpad: false,
};
const SIDEWAYS_IPHONE: SectionScreen = {
  platform: "ios",
  width: "expanded",
  isTablet: false,
  isIpad: false,
};
const NARROW_LINUX_WINDOW: SectionScreen = {
  platform: "linux",
  width: "compact",
  isTablet: false,
  isIpad: false,
};
const IPHONE: SectionScreen = {
  platform: "ios",
  width: "compact",
  isTablet: false,
  isIpad: false,
};
const ANDROID_PHONE: SectionScreen = {
  platform: "android",
  width: "compact",
  isTablet: false,
  isIpad: false,
};
const LANDSCAPE_PHONE: SectionScreen = {
  platform: "android",
  width: "expanded",
  isTablet: false,
  isIpad: false,
};
const ANDROID_TABLETS: readonly SectionScreen[] = [
  { platform: "android", width: "medium", isTablet: true, isIpad: false },
  { platform: "android", width: "expanded", isTablet: true, isIpad: false },
];
const IPADS: readonly SectionScreen[] = [
  { platform: "ios", width: "compact", isTablet: false, isIpad: true },
  { platform: "ios", width: "medium", isTablet: true, isIpad: true },
  { platform: "ios", width: "expanded", isTablet: true, isIpad: true },
];
const WIDE_TABBED_WINDOWS: readonly SectionScreen[] = [
  IPHONE,
  ANDROID_PHONE,
  LINUX_WINDOW,
  MACOS_WINDOW,
  SIDEWAYS_IPHONE,
];
const EVERY_SECTION: readonly BookSection[] = [
  "volumes",
  "chapters",
  "specials",
];
const IN_ORDER: SeriesBookListing = { shown: "all", direction: "ascending" };

test.each(WIDE_TABBED_WINDOWS)(
  "gives $platform a tab for each section of a series with more than one",
  (screen) => {
    expect(sectionTabs(EVERY_SECTION, screen)).toEqual(EVERY_SECTION);
  },
);

test.each(WIDE_TABBED_WINDOWS)(
  "gives a series with one kind of book no tabs on $platform",
  (screen) => {
    expect(sectionTabs(["volumes"], screen)).toEqual([]);
  },
);

test.each<SectionScreen>([
  NARROW_LINUX_WINDOW,
  { platform: "windows", width: "expanded", isTablet: false, isIpad: false },
])("keeps the books in one list on $platform at width $width", (screen) => {
  expect(sectionTabs(EVERY_SECTION, screen)).toEqual([]);
});

test("lists the first section until another is chosen", () => {
  expect(sectionListing(IN_ORDER, EVERY_SECTION, LINUX_WINDOW)).toEqual({
    ...IN_ORDER,
    section: "volumes",
  });
});

test("lists the chosen section with the books shown as chosen", () => {
  const chosen: SeriesBookListing = {
    shown: "unread",
    direction: "descending",
    section: "chapters",
  };

  expect(sectionListing(chosen, EVERY_SECTION, LINUX_WINDOW)).toEqual(chosen);
});

test("lists every book of a section shown as covers", () => {
  const chosen: SeriesBookListing = {
    shown: "unread",
    direction: "ascending",
    section: "specials",
  };

  expect(sectionListing(chosen, EVERY_SECTION, LINUX_WINDOW)).toEqual({
    ...chosen,
    shown: "all",
  });
});

test("keeps the books shown as chosen under an Android phone's covers", () => {
  const chosen: SeriesBookListing = {
    shown: "unread",
    direction: "ascending",
    section: "volumes",
  };

  expect(sectionListing(chosen, EVERY_SECTION, ANDROID_PHONE)).toEqual(chosen);
});

test("keeps the books shown as chosen for an Android phone's series with one kind", () => {
  const chosen: SeriesBookListing = { shown: "unread", direction: "ascending" };

  expect(sectionListing(chosen, ["volumes"], ANDROID_PHONE)).toEqual(chosen);
});

test("lists every book of an iPhone's series with one kind", () => {
  const chosen: SeriesBookListing = { shown: "unread", direction: "ascending" };

  expect(sectionListing(chosen, ["volumes"], IPHONE)).toEqual({
    ...chosen,
    shown: "all",
  });
});

test.each<[readonly BookSection[]]>([
  [EVERY_SECTION],
  [["volumes"]],
  [["specials"]],
])("heads the books of a series of %j on an Android phone", (sections) => {
  expect(hasSectionHeading(sections, ANDROID_PHONE)).toBe(true);
});

test.each<[readonly BookSection[]]>([[["chapters"]], [[]]])(
  "leaves a series of %j to head its own books on an Android phone",
  (sections) => {
    expect(hasSectionHeading(sections, ANDROID_PHONE)).toBe(false);
  },
);

test.each<SectionScreen>([
  IPHONE,
  LINUX_WINDOW,
  NARROW_LINUX_WINDOW,
  LANDSCAPE_PHONE,
  ...IPADS,
  { platform: "linux", width: "expanded", isTablet: true, isIpad: false },
])(
  "keeps a series of volumes only unheaded on $platform at width $width",
  (screen) => {
    expect(hasSectionHeading(["volumes"], screen)).toBe(false);
  },
);

test.each(ANDROID_TABLETS)(
  "heads an Android tablet's books at width $width, keeping the books shown as chosen",
  (screen) => {
    const chosen: SeriesBookListing = {
      shown: "unread",
      direction: "ascending",
    };

    expect(hasSectionHeading(["volumes"], screen)).toBe(true);
    expect(hasSectionHeading(["chapters"], screen)).toBe(false);
    expect(sectionListing(chosen, ["volumes"], screen)).toEqual(chosen);
  },
);

test("goes back to the first section when the chosen one is gone", () => {
  const chosen: SeriesBookListing = { ...IN_ORDER, section: "specials" };

  expect(sectionListing(chosen, ["volumes", "chapters"], LINUX_WINDOW)).toEqual(
    { ...IN_ORDER, section: "volumes" },
  );
});

test("lists every book of the series where no tabs show", () => {
  const chosen: SeriesBookListing = {
    shown: "unread",
    direction: "descending",
    section: "chapters",
  };

  expect(sectionListing(chosen, EVERY_SECTION, NARROW_LINUX_WINDOW)).toEqual({
    shown: "unread",
    direction: "descending",
  });
});

test("takes a series' only section as the one shown", () => {
  expect(shownSection(IN_ORDER, ["specials"])).toBe("specials");
});

test("shows no section for a series whose books have none or several unchosen", () => {
  expect([
    shownSection(IN_ORDER, []),
    shownSection(IN_ORDER, EVERY_SECTION),
  ]).toEqual([undefined, undefined]);
});

for (const screen of WIDE_TABBED_WINDOWS) {
  test.each<[BookSection, string]>([
    ["volumes", "covers"],
    ["chapters", "books"],
    ["specials", "covers"],
  ])(`shows ${screen.platform}'s %s as %s`, (section, view) => {
    const listing = sectionListing(
      { ...IN_ORDER, section },
      EVERY_SECTION,
      screen,
    );

    expect(sectionView(listing, EVERY_SECTION, screen)).toBe(view);
  });
}

test.each([IPHONE, ANDROID_PHONE, MACOS_WINDOW, SIDEWAYS_IPHONE])(
  "shows a series of volumes only as covers on $platform at $width width",
  (screen) => {
    const listing = sectionListing(IN_ORDER, ["volumes"], screen);

    expect([listing, sectionView(listing, ["volumes"], screen)]).toEqual([
      IN_ORDER,
      "covers",
    ]);
  },
);

describe.each(IPADS)("an iPad at $width width", (screen) => {
  test("keeps a tab for each section", () => {
    expect(sectionTabs(EVERY_SECTION, screen)).toEqual(EVERY_SECTION);
  });

  test.each<BookSection>(["volumes", "chapters", "specials"])(
    "lists its %s in rows, with the books shown as chosen",
    (section) => {
      const chosen: SeriesBookListing = {
        shown: "unread",
        direction: "ascending",
        section,
      };

      expect(sectionListing(chosen, EVERY_SECTION, screen)).toEqual(chosen);
      expect(sectionView(chosen, EVERY_SECTION, screen)).toBe("books");
    },
  );

  test("lists a series of volumes only in rows", () => {
    expect(sectionView(IN_ORDER, ["volumes"], screen)).toBe("books");
  });
});

test("keeps the books list for chapters only and for unsorted books", () => {
  expect([
    sectionView(IN_ORDER, ["chapters"], LINUX_WINDOW),
    sectionView(IN_ORDER, [], LINUX_WINDOW),
  ]).toEqual(["books", "books"]);
});

test("lists a series of chapters only newest first on an Android phone", () => {
  expect(firstDirection(["chapters"], "android")).toBe("descending");
});

test.each<[readonly BookSection[], PhonePlatform | undefined]>([
  [["chapters"], "ios"],
  [["chapters"], undefined],
  [["volumes"], "android"],
  [["volumes", "chapters"], "android"],
  [[], "android"],
])("lists %j in order on %s", (sections, phone) => {
  expect(firstDirection(sections, phone)).toBe("ascending");
});

test("keeps the books list for volumes in a narrow window", () => {
  expect(sectionView(IN_ORDER, ["volumes"], NARROW_LINUX_WINDOW)).toBe("books");
});

test.each<BookSection>(["volumes", "chapters", "specials"])(
  "lists a Linux series of %s alone as a table, with the books shown as chosen",
  (section) => {
    const chosen: SeriesBookListing = {
      shown: "unread",
      direction: "ascending",
    };

    expect(sectionView(chosen, [section], LINUX_WINDOW)).toBe("books");
    expect(sectionListing(chosen, [section], LINUX_WINDOW)).toEqual(chosen);
  },
);

test("keeps the covers of a Linux series whose volumes are made of chapters", () => {
  const screen = { ...LINUX_WINDOW, holdsChapterVolumes: true };

  expect(sectionView(IN_ORDER, ["volumes"], screen)).toBe("covers");
  expect(sectionListing(IN_ORDER, ["volumes"], screen).shown).toBe("all");
});

test("keeps the books list for volumes made of chapters in a narrow window", () => {
  const screen = { ...NARROW_LINUX_WINDOW, holdsChapterVolumes: true };

  expect(sectionView(IN_ORDER, ["volumes"], screen)).toBe("books");
});

test("keeps a macOS series of volumes alone as covers", () => {
  expect(sectionView(IN_ORDER, ["volumes"], MACOS_WINDOW)).toBe("covers");
});
