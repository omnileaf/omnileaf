import type {
  BookSection,
  Platform,
  SeriesBookListing,
  SortDirection,
} from "#lib/ipc/bindings.ts";
import type { WidthClass } from "#lib/page/breakpoints.ts";
import type { PhonePlatform } from "#lib/page/platform.ts";

import { sectionTabsLook } from "./section-tabs-look";

export type SectionView = "covers" | "books";

export type ListingChange = Partial<
  Pick<SeriesBookListing, "section" | "direction" | "shown">
>;

function onlySection(
  sections: readonly BookSection[],
): BookSection | undefined {
  const [only, ...others] = sections;
  return others.length === 0 ? only : undefined;
}

export function isChaptersOnly(sections: readonly BookSection[]): boolean {
  return onlySection(sections) === "chapters";
}

export function firstDirection(
  sections: readonly BookSection[],
  phone: PhonePlatform | undefined,
): SortDirection {
  return phone === "android" && isChaptersOnly(sections)
    ? "descending"
    : "ascending";
}

export interface SectionScreen {
  readonly platform: Platform;
  readonly width: WidthClass;
  readonly isTablet: boolean;
  readonly isIpad: boolean;
  /** Whether the series files chapters in volumes, each of which is one cover with its own page. */
  readonly holdsChapterVolumes?: boolean;
}

/** Where a series of one kind of book is a table whichever kind that is. */
const TABLED_WHEN_ALONE: readonly Platform[] = ["linux"];

type SectionViews = Readonly<Record<BookSection, SectionView>>;

const COVERS_FOR_PICTURE_SECTIONS: SectionViews = {
  volumes: "covers",
  chapters: "books",
  specials: "covers",
};

const ROWS_FOR_EVERY_SECTION: SectionViews = {
  volumes: "books",
  chapters: "books",
  specials: "books",
};

const SECTION_VIEWS = {
  linux: COVERS_FOR_PICTURE_SECTIONS,
  macos: COVERS_FOR_PICTURE_SECTIONS,
  ios: COVERS_FOR_PICTURE_SECTIONS,
  windows: undefined,
  android: COVERS_FOR_PICTURE_SECTIONS,
} satisfies Record<Platform, SectionViews | undefined>;

const TABBED_AT_ANY_WIDTH: readonly Platform[] = ["ios", "android"];

function sectionViews(screen: SectionScreen): SectionViews | undefined {
  if (screen.isIpad) {
    return ROWS_FOR_EVERY_SECTION;
  }
  return screen.width === "expanded" ||
    TABBED_AT_ANY_WIDTH.includes(screen.platform)
    ? SECTION_VIEWS[screen.platform]
    : undefined;
}

export function sectionTabs<Tab>(
  sections: readonly Tab[],
  screen: SectionScreen,
): readonly Tab[] {
  return sectionViews(screen) !== undefined && sections.length > 1
    ? sections
    : [];
}

export function shownSection(
  listing: SeriesBookListing,
  sections: readonly BookSection[],
): BookSection | undefined {
  return listing.section ?? onlySection(sections);
}

export function sectionView(
  listing: SeriesBookListing,
  sections: readonly BookSection[],
  screen: SectionScreen,
): SectionView {
  const section = shownSection(listing, sections);
  const isTabled =
    TABLED_WHEN_ALONE.includes(screen.platform) &&
    sections.length === 1 &&
    screen.holdsChapterVolumes !== true;
  return section === undefined || isTabled
    ? "books"
    : (sectionViews(screen)?.[section] ?? "books");
}

function chosenSection(
  listing: SeriesBookListing,
  tabs: readonly BookSection[],
): SeriesBookListing {
  const { shown, direction, section } = listing;
  const [first] = tabs;
  if (first === undefined) {
    return { shown, direction };
  }
  return {
    shown,
    direction,
    section: section != null && tabs.includes(section) ? section : first,
  };
}

export function sectionListing(
  listing: SeriesBookListing,
  sections: readonly BookSection[],
  screen: SectionScreen,
): SeriesBookListing {
  const chosen = chosenSection(listing, sectionTabs(sections, screen));
  return sectionView(chosen, sections, screen) === "covers" &&
    !hasSectionHeading(sections, screen)
    ? { ...chosen, shown: "all" }
    : chosen;
}

export function hasSectionHeading(
  sections: readonly BookSection[],
  screen: SectionScreen,
): boolean {
  return (
    sectionTabsLook(screen.platform, screen.width, screen.isTablet).controls ===
      "heading" &&
    (sectionTabs(sections, screen).length > 0 ||
      isOneKindOfCovers(sections, screen))
  );
}

function isOneKindOfCovers(
  sections: readonly BookSection[],
  screen: SectionScreen,
): boolean {
  const only = onlySection(sections);
  return only !== undefined && sectionViews(screen)?.[only] === "covers";
}
