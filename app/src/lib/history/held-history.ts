import type {
  BookReading,
  HistoryEntry,
  HistoryPage,
  ReadTo,
} from "#lib/ipc/bindings.ts";

type HistoryPlace = Pick<
  HistoryEntry,
  "startedAtMs" | "utcOffsetMinutes" | "day" | "series"
>;

/** Where each book stood in History when it was left, by book. */
export type HistoryPlaces = ReadonlyMap<string, HistoryPlace>;

/** A book already held elsewhere keeps the place it was held in, so leaving again moves nothing either. */
export function historyPlaces(
  entries: readonly HistoryEntry[],
  held: HistoryPlaces = new Map(),
): HistoryPlaces {
  return new Map(
    entries.map((entry) => [entry.book, held.get(entry.book) ?? entry]),
  );
}

function groupKey({ day, series }: HistoryPlace): string {
  return `${String(day.day)}:${series}`;
}

function sortedByPlace(
  entries: readonly HistoryEntry[],
  places: HistoryPlaces,
): HistoryEntry[] {
  const heldGroups = new Map<string, number>();
  for (const place of places.values()) {
    const key = groupKey(place);
    heldGroups.set(
      key,
      Math.max(heldGroups.get(key) ?? place.startedAtMs, place.startedAtMs),
    );
  }
  const placed = entries.map((entry) => ({
    entry,
    at:
      places.get(entry.book)?.startedAtMs ??
      heldGroups.get(groupKey(entry)) ??
      entry.startedAtMs,
  }));
  return placed
    .sort((one, other) => other.at - one.at)
    .map(({ entry }) => entry);
}

/** The entries as they are now, in the places books were left in, with new ones where they belong. */
export function heldInPlace(
  entries: readonly HistoryEntry[],
  places: HistoryPlaces,
): readonly HistoryEntry[] {
  const days = new Map(entries.map(({ day }) => [day.day, day]));
  const shown = entries.map((entry) => {
    const place = places.get(entry.book);
    return place === undefined || place.day.day === entry.day.day
      ? entry
      : {
          ...entry,
          startedAtMs: place.startedAtMs,
          utcOffsetMinutes: place.utcOffsetMinutes,
          day: days.get(place.day.day) ?? place.day,
        };
  });
  return sortedByPlace(shown, places);
}

function readToAfter(readTo: ReadTo, reading: BookReading): ReadTo {
  if (reading.state === "read") {
    return { state: "end" };
  }
  return reading.state === "started" &&
    reading.page !== null &&
    readTo.state === "page"
    ? { ...readTo, page: reading.page }
    : readTo;
}

export function historyReadTo(
  entries: readonly HistoryEntry[],
  readings: ReadonlyMap<string, BookReading>,
): readonly HistoryEntry[] {
  return entries.map((entry) => {
    const reading = readings.get(entry.book);
    return reading === undefined
      ? entry
      : { ...entry, reading, readTo: readToAfter(entry.readTo, reading) };
  });
}

/** Whether History still lists every one of `entries`, reading back no further than the oldest of them started. */
export async function stillListsAll(
  entries: readonly HistoryEntry[],
  readPage: (after: HistoryPage["next"]) => Promise<HistoryPage | undefined>,
): Promise<boolean> {
  const missing = new Set<string>(entries.map(({ book }) => book));
  const oldest = Math.min(...entries.map(({ startedAtMs }) => startedAtMs));
  let after: HistoryPage["next"] = null;
  while (missing.size > 0) {
    const page: HistoryPage | undefined = await readPage(after);
    if (page === undefined) {
      return false;
    }
    for (const { book } of page.entries) {
      missing.delete(book);
    }
    const last = page.entries.at(-1);
    after = page.next;
    if (after === null || last === undefined || last.startedAtMs < oldest) {
      break;
    }
  }
  return missing.size === 0;
}
