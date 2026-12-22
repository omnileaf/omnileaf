import {
  DEFAULT_LIBRARY_LISTING,
  type Inclusion,
  type LibraryFilter,
  type LibraryFilterChoices,
  type LibraryListing,
  type LibrarySortBy,
  type SortDirection,
} from "#lib/ipc/bindings.ts";

/** The reading-state conditions the library filters by, in the order the filter shows them. */
export type FilterCondition = "unread" | "started" | "finished";

export const NO_FILTER_CHOICES: LibraryFilterChoices = {
  formats: [],
  languages: [],
  tags: [],
  ratesAdult: false,
  keepsBookmarks: false,
  smart: [],
};

export const NEW_LIBRARY_LISTING: LibraryListing = {
  sort: { ...DEFAULT_LIBRARY_LISTING.sort },
  filter: {
    ...DEFAULT_LIBRARY_LISTING.filter,
    formats: [],
    languages: [],
    tags: [],
    smart: [],
  },
};

export const FILTER_CONDITIONS: readonly FilterCondition[] = [
  "unread",
  "started",
  "finished",
];

export const INCLUSIONS: readonly Inclusion[] = ["any", "only", "hide"];

export const SORTS: readonly LibrarySortBy[] = [
  "title",
  "lastRead",
  "dateAdded",
  "lastUpdated",
  "unreadCount",
  "timeLeft",
];

/** Titles read from A to Z, the series added, read or updated last, or with the most left unread, are the ones looked for first, and so are the series quickest to finish. */
const NATURAL_DIRECTIONS = {
  title: "ascending",
  dateAdded: "descending",
  lastRead: "descending",
  lastUpdated: "descending",
  unreadCount: "descending",
  timeLeft: "ascending",
} as const satisfies Record<LibrarySortBy, SortDirection>;

const OPPOSITE_DIRECTIONS = {
  ascending: "descending",
  descending: "ascending",
} as const satisfies Record<SortDirection, SortDirection>;

export function sortedBy(
  listing: LibraryListing,
  by: LibrarySortBy,
): LibraryListing {
  if (listing.sort.by === by) {
    return listing;
  }
  return { ...listing, sort: { by, direction: NATURAL_DIRECTIONS[by] } };
}

export function reversed(listing: LibraryListing): LibraryListing {
  const direction = OPPOSITE_DIRECTIONS[listing.sort.direction];
  return { ...listing, sort: { ...listing.sort, direction } };
}

export function filteredBy(
  listing: LibraryListing,
  condition: FilterCondition,
  inclusion: Inclusion,
): LibraryListing {
  return { ...listing, filter: { ...listing.filter, [condition]: inclusion } };
}

export interface AdultSeen {
  readonly leavesOutAdult: boolean;
}

export const ADULT_LISTED: AdultSeen = { leavesOutAdult: false };

export function appliedFilter(
  filter: LibraryFilter,
  { leavesOutAdult }: AdultSeen,
): LibraryFilter {
  return leavesOutAdult ? { ...filter, adult: "any" } : filter;
}

export function withoutFilters(
  listing: LibraryListing,
  { leavesOutAdult }: AdultSeen = ADULT_LISTED,
): LibraryListing {
  return {
    ...listing,
    filter: leavesOutAdult
      ? { ...NEW_LIBRARY_LISTING.filter, adult: listing.filter.adult }
      : NEW_LIBRARY_LISTING.filter,
  };
}

export type ChosenFrom = "formats" | "languages" | "smart";

export type TagAliases = LibraryFilterChoices["tagAliases"];

export type IncludedBy = "adult" | "bookmarked";

export function toggledIn<Key extends ChosenFrom>(
  listing: LibraryListing,
  key: Key,
  value: LibraryFilter[Key][number],
): LibraryListing {
  const chosen: readonly string[] = listing.filter[key];
  const toggled = chosen.includes(value)
    ? chosen.filter((each) => each !== value)
    : [...chosen, value];
  return { ...listing, filter: { ...listing.filter, [key]: toggled } };
}

export function tagChoice(tag: string, aliases: TagAliases): string {
  return aliases !== undefined && Object.hasOwn(aliases, tag)
    ? (aliases[tag] ?? tag)
    : tag;
}

export function selectedTags(
  tags: readonly string[],
  aliases: TagAliases,
): Map<string, string> {
  const selected = new Map<string, string>();
  for (const tag of tags) {
    const choice = tagChoice(tag, aliases);
    if (!selected.has(choice)) {
      selected.set(choice, tag);
    }
  }
  return selected;
}

export function toggledTag(
  listing: LibraryListing,
  tag: string,
  aliases: TagAliases,
): LibraryListing {
  const selected = selectedTags(listing.filter.tags, aliases);
  const choice = tagChoice(tag, aliases);
  if (!selected.delete(choice)) {
    selected.set(choice, tag);
  }
  return {
    ...listing,
    filter: { ...listing.filter, tags: [...selected.values()] },
  };
}

export function withInclusion(
  listing: LibraryListing,
  key: IncludedBy,
  inclusion: Inclusion,
): LibraryListing {
  return { ...listing, filter: { ...listing.filter, [key]: inclusion } };
}

function letsInEvery(
  wider: readonly string[],
  narrower: readonly string[],
): boolean {
  return (
    wider.length === 0 ||
    (narrower.length > 0 && narrower.every((one) => wider.includes(one)))
  );
}

/** Whether `wider` is sure to keep every series `narrower` lets through. */
export function letsThroughAllOf(
  narrower: LibraryFilter,
  wider: LibraryFilter,
): boolean {
  const inclusions = [
    "unread",
    "started",
    "finished",
    "adult",
    "bookmarked",
  ] as const;
  return (
    inclusions.every(
      (key) => wider[key] === "any" || wider[key] === narrower[key],
    ) &&
    letsInEvery(wider.formats, narrower.formats) &&
    letsInEvery(wider.languages, narrower.languages) &&
    letsInEvery(wider.tags, narrower.tags) &&
    wider.smart.every((one) => narrower.smart.includes(one))
  );
}

function readFiltersOn(filter: LibraryFilter): number {
  if (readStateOf(filter) !== "any") {
    return 1;
  }
  return FILTER_CONDITIONS.filter((condition) => filter[condition] !== "any")
    .length;
}

export function filtersOn(
  saved: LibraryFilter,
  aliases?: TagAliases,
  adult: AdultSeen = ADULT_LISTED,
): number {
  const filter = appliedFilter(saved, adult);
  const included = [filter.adult, filter.bookmarked].filter(
    (inclusion) => inclusion !== "any",
  ).length;
  return (
    readFiltersOn(filter) +
    filter.formats.length +
    filter.languages.length +
    selectedTags(filter.tags, aliases).size +
    filter.smart.length +
    included
  );
}

export type ReadState = "any" | "unread" | "inProgress" | "read";

export const READ_STATES: readonly ReadState[] = [
  "any",
  "unread",
  "inProgress",
  "read",
];

const READ_STATE_FILTERS = {
  any: { unread: "any", started: "any", finished: "any" },
  unread: { unread: "any", started: "hide", finished: "any" },
  inProgress: { unread: "any", started: "only", finished: "hide" },
  read: { unread: "any", started: "any", finished: "only" },
} as const satisfies Record<ReadState, Pick<LibraryFilter, FilterCondition>>;

export function readStateOf(filter: LibraryFilter): ReadState {
  return (
    READ_STATES.find((state) =>
      FILTER_CONDITIONS.every(
        (condition) =>
          READ_STATE_FILTERS[state][condition] === filter[condition],
      ),
    ) ?? "any"
  );
}

export function withReadState(
  listing: LibraryListing,
  state: ReadState,
): LibraryListing {
  return {
    ...listing,
    filter: { ...listing.filter, ...READ_STATE_FILTERS[state] },
  };
}
