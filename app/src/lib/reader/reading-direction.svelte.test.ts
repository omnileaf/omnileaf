import { expect, test, vi } from "vitest";

import { OUTSIDE_LIBRARY_KEY } from "./opened-book.ts";
import {
  directionOfBook,
  inReadingOrder,
  NewSeriesReadingMode,
  type ReadingDirection,
  type ReadingModeChoice,
  SeriesReadingDirection,
} from "./reading-direction.svelte";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a1";
const OTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000a2";
const NOT_WRITTEN = null;
const CAN_T_TELL = null;

interface Opening {
  readonly written?: ReadingDirection | null;
  readonly strip?: boolean | null;
  readonly folder?: ReadingModeChoice;
}

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

test("leaves a series to the app, which reads it left to right when its book doesn't say", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    NOT_WRITTEN,
    CAN_T_TELL,
  );

  expect([reading.choice, reading.direction, reading.isDetected]).toEqual([
    "automatic",
    "leftToRight",
    false,
  ]);
});

test("reads a series left to the app the way its book says", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    "rightToLeft",
    CAN_T_TELL,
  );

  expect([reading.direction, reading.isDetected]).toEqual([
    "rightToLeft",
    true,
  ]);
});

test("reads a series' book that doesn't say the way an earlier book of it did, and only for it", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, SERIES, "rightToLeft", CAN_T_TELL);

  const readings = [SERIES, OTHER_SERIES].map(
    (series) =>
      new SeriesReadingDirection(store, series, NOT_WRITTEN, CAN_T_TELL),
    CAN_T_TELL,
  );

  expect(
    readings.map((reading) => [reading.direction, reading.isDetected]),
  ).toEqual([
    ["rightToLeft", true],
    ["leftToRight", false],
  ]);
});

test("follows the book over what an earlier book of the series said", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, SERIES, "rightToLeft", CAN_T_TELL);

  const reading = new SeriesReadingDirection(
    store,
    SERIES,
    "leftToRight",
    CAN_T_TELL,
  );

  expect(reading.direction).toBe("leftToRight");
});

test("reads a series the way chosen by hand over the way its book says", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    "rightToLeft",
    CAN_T_TELL,
  );

  reading.choose("leftToRight");

  expect([reading.direction, reading.isDetected]).toEqual([
    "leftToRight",
    false,
  ]);
});

test("reads a series right to left once chosen by hand", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    NOT_WRITTEN,
    CAN_T_TELL,
  );

  reading.choose("rightToLeft");

  expect([reading.choice, reading.direction]).toEqual([
    "rightToLeft",
    "rightToLeft",
  ]);
});

test("remembers the direction chosen for a series, and only for it", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, CAN_T_TELL).choose(
    "rightToLeft",
  );

  const choices = [SERIES, OTHER_SERIES].map(
    (series) =>
      new SeriesReadingDirection(store, series, NOT_WRITTEN, CAN_T_TELL).choice,
    CAN_T_TELL,
  );

  expect(choices).toEqual(["rightToLeft", "automatic"]);
});

test("leaves a series to the app when what was stored isn't a direction", () => {
  const store = memoryStore();
  store.setItem(`omnileaf.readingDirection.${SERIES}`, "upward");

  const reading = new SeriesReadingDirection(
    store,
    SERIES,
    NOT_WRITTEN,
    CAN_T_TELL,
  );

  expect(reading.choice).toBe("automatic");
});

test("turns the way the book reads, a step to the right going back in a book read right to left", () => {
  const turns = (["leftToRight", "rightToLeft"] as const).flatMap((direction) =>
    (["next", "previous"] as const).map((turn) =>
      inReadingOrder(turn, direction),
    ),
  );

  expect(turns).toEqual(["next", "previous", "previous", "next"]);
});

test("reads a series left to the app as a long strip when its pages look like one", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    NOT_WRITTEN,
    true,
  );

  expect([reading.mode, reading.isStripDetected]).toEqual(["longStrip", true]);
});

test("pages through a series looking like a long strip once a direction is chosen", () => {
  const reading = new SeriesReadingDirection(
    memoryStore(),
    SERIES,
    NOT_WRITTEN,
    true,
  );

  reading.choose("rightToLeft");

  expect([reading.mode, reading.direction]).toEqual(["paged", "rightToLeft"]);
});

test("reads a series as a long strip once that's chosen, whatever its pages look like", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, false).choose(
    "longStrip",
  );

  const again = new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, false);

  expect([again.choice, again.mode, again.isStripDetected]).toEqual([
    "longStrip",
    "longStrip",
    false,
  ]);
});

test("remembers a series looked like a long strip for a book whose pages can't tell", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, true);

  const later = new SeriesReadingDirection(
    store,
    SERIES,
    NOT_WRITTEN,
    CAN_T_TELL,
  );
  const other = new SeriesReadingDirection(
    store,
    OTHER_SERIES,
    NOT_WRITTEN,
    CAN_T_TELL,
  );

  expect([later.mode, other.mode]).toEqual(["longStrip", "paged"]);
});

test("starts a series with no choice of its own in the reading mode chosen for new series", () => {
  const store = memoryStore();
  new NewSeriesReadingMode(store).choose("longStrip");

  const fresh = new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, false);
  new SeriesReadingDirection(store, OTHER_SERIES, NOT_WRITTEN, false).choose(
    "leftToRight",
  );
  const chosen = new SeriesReadingDirection(
    store,
    OTHER_SERIES,
    NOT_WRITTEN,
    false,
  );

  expect([fresh.mode, chosen.mode]).toEqual(["longStrip", "paged"]);
});

test("leaves new series to the app until a reading mode is chosen for them", () => {
  expect(new NewSeriesReadingMode(memoryStore()).choice).toBe("automatic");
});

/** Opens a series afresh, as the reader does, with what its book and its folder say. */
function opened(
  store: ReturnType<typeof memoryStore>,
  { written = NOT_WRITTEN, strip = false, folder }: Opening = {},
): SeriesReadingDirection {
  return new SeriesReadingDirection(store, SERIES, written, strip, folder);
}

function shown(reading: SeriesReadingDirection) {
  return [reading.choice, reading.mode, reading.direction];
}

test.each([
  ["rightToLeft", "leftToRight"],
  ["rightToLeft", "automatic"],
  ["leftToRight", "rightToLeft"],
] as const)(
  "reads a series %s as its book says while new series read as %s",
  (written, choice) => {
    const store = memoryStore();
    const first = opened(store, { written });
    new NewSeriesReadingMode(store).choose(choice);

    for (const reading of [first, opened(store)]) {
      expect(shown(reading)).toEqual(["automatic", "paged", written]);
      expect(reading.isDetected).toBe(true);
    }
  },
);

test.each(["leftToRight", "rightToLeft"] as const)(
  "keeps the long strip chosen for new series or the folder while the book only says %s",
  (written) => {
    const byDefault = memoryStore();
    new NewSeriesReadingMode(byDefault).choose("longStrip");
    const byFolder = memoryStore();
    new NewSeriesReadingMode(byFolder).choose("leftToRight");

    for (const reading of [
      opened(byDefault, { written }),
      opened(byDefault),
      opened(byFolder, { written, folder: "longStrip" }),
      opened(byFolder),
    ]) {
      expect(shown(reading)).toEqual(["automatic", "longStrip", written]);
      expect([reading.isStripDetected, reading.isDetected]).toEqual([
        false,
        false,
      ]);
    }
  },
);

test("pages through a book that says its direction in a folder read in pages while new series read as a long strip", () => {
  const store = memoryStore();
  new NewSeriesReadingMode(store).choose("longStrip");

  expect(
    shown(opened(store, { written: "leftToRight", folder: "rightToLeft" })),
  ).toEqual(["automatic", "paged", "leftToRight"]);
});

test("reads a book opened outside the library by what it says alone, not by the one opened before", () => {
  const store = memoryStore();
  new NewSeriesReadingMode(store).choose("leftToRight");
  const outside = (
    written: ReadingDirection | null,
    strip: boolean | null,
  ): SeriesReadingDirection =>
    new SeriesReadingDirection(store, OUTSIDE_LIBRARY_KEY, written, strip);
  const first = outside("rightToLeft", true);
  expect(shown(first)).toEqual(["automatic", "longStrip", "rightToLeft"]);

  const next = outside(NOT_WRITTEN, CAN_T_TELL);

  expect(shown(next)).toEqual(["automatic", "paged", "leftToRight"]);
  expect(next.isDetected).toBe(false);
});

test("ignores what a book opened outside the library left stored before", () => {
  const store = memoryStore();
  store.setItem("omnileaf.detectedReadingDirection.", "rightToLeft");
  store.setItem("omnileaf.detectedStrip.", "strip");

  expect(
    shown(
      new SeriesReadingDirection(
        store,
        OUTSIDE_LIBRARY_KEY,
        NOT_WRITTEN,
        CAN_T_TELL,
      ),
    ),
  ).toEqual(["automatic", "paged", "leftToRight"]);
});

test("reads a series as the long strip its pages look like over the folder's mode and the one for new series", () => {
  const store = memoryStore();
  new NewSeriesReadingMode(store).choose("rightToLeft");

  const reading = opened(store, { strip: true, folder: "leftToRight" });

  expect([reading.choice, reading.mode]).toEqual(["automatic", "longStrip"]);
  expect(reading.isStripDetected).toBe(true);
});

test("follows the mode for new series each time it changes while the books say nothing", () => {
  const store = memoryStore();
  const newSeries = new NewSeriesReadingMode(store);

  newSeries.choose("rightToLeft");
  const first = opened(store);
  expect(shown(first)).toEqual(["automatic", "paged", "rightToLeft"]);
  expect(first.isDetected).toBe(false);
  newSeries.choose("longStrip");
  const second = opened(store);
  expect(second.mode).toBe("longStrip");
  expect(second.isStripDetected).toBe(false);
  newSeries.choose("automatic");

  expect(shown(opened(store))).toEqual(["automatic", "paged", "leftToRight"]);
});

test("keeps a series left to right once chosen by hand, whatever its book says and new series read as", () => {
  const store = memoryStore();
  opened(store, { written: "rightToLeft", folder: "longStrip" }).choose(
    "leftToRight",
  );

  for (const choice of ["longStrip", "rightToLeft"] as const) {
    new NewSeriesReadingMode(store).choose(choice);

    expect(shown(opened(store, { written: "rightToLeft" }))).toEqual([
      "leftToRight",
      "paged",
      "leftToRight",
    ]);
  }
});

test("keeps the folder's mode when the one for new series changes, until a book says otherwise", () => {
  const store = memoryStore();
  opened(store, { folder: "rightToLeft" });
  new NewSeriesReadingMode(store).choose("longStrip");

  expect(shown(opened(store))).toEqual(["automatic", "paged", "rightToLeft"]);
  expect(opened(store, { written: "leftToRight" }).direction).toBe(
    "leftToRight",
  );
  expect(opened(store, { strip: true }).mode).toBe("longStrip");
});

test.each([
  {
    from: "its book's direction",
    opening: { written: "rightToLeft" },
    newSeries: "leftToRight",
    mode: "paged",
    direction: "rightToLeft",
  },
  {
    from: "its pages' shape",
    opening: { strip: true },
    newSeries: "rightToLeft",
    mode: "longStrip",
    direction: "leftToRight",
  },
  {
    from: "its folder's mode",
    opening: { folder: "rightToLeft" },
    newSeries: "longStrip",
    mode: "paged",
    direction: "rightToLeft",
  },
  {
    from: "the mode for new series",
    opening: {},
    newSeries: "longStrip",
    mode: "longStrip",
    direction: "leftToRight",
  },
] as const satisfies readonly {
  from: string;
  opening: Opening;
  newSeries: ReadingModeChoice;
  mode: string;
  direction: string;
}[])(
  "goes back to $from once a series is set to Automatic again",
  ({ opening, newSeries, mode, direction }) => {
    const store = memoryStore();
    new NewSeriesReadingMode(store).choose(newSeries);
    const reading = opened(store, opening);
    reading.choose(mode === "paged" ? "longStrip" : "rightToLeft");

    expect([reading.automaticMode, reading.automaticDirection]).toEqual([
      mode,
      direction,
    ]);
    reading.choose("automatic");

    expect(shown(reading)).toEqual(["automatic", mode, direction]);
    expect(shown(opened(store, { strip: CAN_T_TELL }))).toEqual([
      "automatic",
      mode,
      direction,
    ]);
  },
);

test("remembers the folder's mode of a series chosen by hand before its pages could be told apart", () => {
  const store = memoryStore();
  opened(store, { strip: CAN_T_TELL, folder: "rightToLeft" }).choose(
    "longStrip",
  );
  opened(store, { folder: "rightToLeft" }).choose("automatic");

  expect(opened(store).direction).toBe("rightToLeft");
});

test("tells which way a book of a series opens without keeping what the book says", () => {
  const store = memoryStore();
  const keep = vi.spyOn(store, "setItem");
  const opens = [
    directionOfBook(SERIES, "rightToLeft", store),
    directionOfBook(SERIES, NOT_WRITTEN, store),
  ];
  const kept = keep.mock.calls.length;
  new SeriesReadingDirection(store, SERIES, NOT_WRITTEN, CAN_T_TELL).choose(
    "leftToRight",
  );
  opens.push(directionOfBook(SERIES, "rightToLeft", store));

  expect(opens).toEqual(["rightToLeft", "leftToRight", "leftToRight"]);
  expect(kept).toBe(0);
});
