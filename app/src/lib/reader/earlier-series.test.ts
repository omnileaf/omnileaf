import { expect, test } from "vitest";

import { ListingChoices } from "#lib/series-sections/listing-choices.ts";

import { settingsKeyOf, takeOverSettings } from "./earlier-series.ts";
import { ReaderSettings } from "./reader-settings.svelte.ts";
import {
  type ReadingModeChoice,
  SeriesReadingDirection,
} from "./reading-direction.svelte.ts";
import { directionFoundKey, SeenOnce, stripFoundKey } from "./seen-once.ts";

const OLD = "0190a3e4-0000-8000-8000-0000000000a1";
const OTHER_OLD = "0190a3e4-0000-8000-8000-0000000000a2";
const JOINED = "0190a3e4-0000-8000-8000-0000000000a3";
const JOINED_AGAIN = "0190a3e4-0000-8000-8000-0000000000a4";

/** A web view's storage that can stop taking anything in after some more writes, as a full one does. */
function memoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    writesLeft: Number.POSITIVE_INFINITY,
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.writesLeft === 0) {
        throw new Error("the storage is full");
      }
      this.writesLeft -= 1;
      values.set(key, value);
    },
  };
}

type Store = ReturnType<typeof memoryStore>;

function direction(store: Store, series: string): SeriesReadingDirection {
  return new SeriesReadingDirection(store, series, null, null);
}

function choose(store: Store, series: string, choice: ReadingModeChoice): void {
  direction(store, series).choose(choice);
}

function chosen(store: Store, series: string): ReadingModeChoice {
  return direction(store, series).choice;
}

function setEverything(store: Store, series: string): void {
  new SeriesReadingDirection(store, series, "rightToLeft", true, "longStrip");
  choose(store, series, "rightToLeft");
  const settings = new ReaderSettings(store, series);
  settings.applyTo("series");
  settings.change("background", "white");
  settings.change("fit", "width");
  settings.changeSpeed(7);
  settings.saveSpeedFor("series");
  new SeenOnce(store, stripFoundKey(series)).see();
  new SeenOnce(store, directionFoundKey(series)).see();
  new ListingChoices(store).keep(series, {
    direction: "descending",
    shown: "unread",
    section: "chapters",
  });
}

function everythingShown(store: Store, series: string) {
  const reading = direction(store, series);
  const settings = new ReaderSettings(store, series);
  const listing = new ListingChoices(store).of(series);
  return {
    choice: reading.choice,
    automaticMode: reading.automaticMode,
    automaticDirection: reading.automaticDirection,
    scope: settings.scope,
    speedSavedFor: settings.speedSavedFor,
    look: settings.look,
    isStripFoundSeen: new SeenOnce(store, stripFoundKey(series)).isSeen,
    isDirectionFoundSeen: new SeenOnce(store, directionFoundKey(series)).isSeen,
    listing,
  };
}

test("goes on with everything kept for the series whose books it took over", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  const before = everythingShown(store, OLD);

  takeOverSettings(store, JOINED, [OLD]);

  expect(before).toMatchObject({
    choice: "rightToLeft",
    automaticMode: "longStrip",
    scope: "series",
    look: { background: "white", fit: "width", screensPerMinute: 7 },
    isStripFoundSeen: true,
    isDirectionFoundSeen: true,
    listing: { shown: "unread" },
  });
  expect(everythingShown(store, JOINED)).toEqual(before);
  expect(everythingShown(store, OLD)).toEqual(before);
});

test("copies every key a series has settings under", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  const kept = [...store.values.keys()].filter((key) => key.endsWith(OLD));

  takeOverSettings(store, JOINED, [OLD]);

  expect(kept.map((key) => key.replace(OLD, JOINED))).toHaveLength(9);
  for (const key of kept) {
    expect(store.getItem(key.replace(OLD, JOINED))).toBe(store.getItem(key));
  }
});

test("keeps what the series had set for itself and fills in only the rest", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  choose(store, JOINED, "leftToRight");
  const own = new ReaderSettings(store, JOINED);
  own.applyTo("series");
  own.change("background", "grey");
  new ListingChoices(store).keep(JOINED, { shown: "bookmarked" });

  takeOverSettings(store, JOINED, [OLD]);

  expect(everythingShown(store, JOINED)).toMatchObject({
    choice: "leftToRight",
    look: { background: "grey", fit: "width", screensPerMinute: 7 },
    listing: {
      direction: "descending",
      shown: "bookmarked",
      section: "chapters",
    },
  });
});

test("brings nothing back that was put back to its default since", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  takeOverSettings(store, JOINED, [OLD]);

  choose(store, JOINED, "automatic");
  const settings = new ReaderSettings(store, JOINED);
  settings.change("background", "black");
  settings.useDefaultSpeed();
  takeOverSettings(store, JOINED, [OLD]);

  expect(everythingShown(store, JOINED)).toMatchObject({
    choice: "automatic",
    look: { background: "black", fit: "width", screensPerMinute: 3 },
  });
});

test("leaves the default speed alone when another series with a speed joins later", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  setEverything(store, OTHER_OLD);
  takeOverSettings(store, JOINED, [OLD]);
  new ReaderSettings(store, JOINED).useDefaultSpeed();

  takeOverSettings(store, JOINED, [OLD, OTHER_OLD]);

  expect(new ReaderSettings(store, JOINED).speed).toBe(3);
});

test("takes what the first of two joined series had set, then what only the other had", () => {
  const store = memoryStore();
  choose(store, OLD, "rightToLeft");
  choose(store, OTHER_OLD, "longStrip");
  const other = new ReaderSettings(store, OTHER_OLD);
  other.applyTo("series");
  other.change("fit", "width");

  takeOverSettings(store, JOINED, [OLD, OTHER_OLD]);

  expect(chosen(store, JOINED)).toBe("rightToLeft");
  expect(new ReaderSettings(store, JOINED).look.fit).toBe("width");
});

test("reaches through a chain of joins none of whose books were opened in between", () => {
  const store = memoryStore();
  choose(store, OLD, "rightToLeft");

  takeOverSettings(store, JOINED_AGAIN, [JOINED, OLD]);

  expect(chosen(store, JOINED_AGAIN)).toBe("rightToLeft");
});

test("brings nothing back through a chain that was put back to its default on the way", () => {
  const store = memoryStore();
  const old = new ReaderSettings(store, OLD);
  old.changeSpeed(7);
  takeOverSettings(store, JOINED, [OLD]);
  new ReaderSettings(store, JOINED).useDefaultSpeed();

  takeOverSettings(store, JOINED_AGAIN, [JOINED, OLD]);

  expect(new ReaderSettings(store, JOINED_AGAIN).speed).toBe(3);
});

test("lets each series keep its own once a join is undone, and fills in what was set meanwhile", () => {
  const store = memoryStore();
  choose(store, OLD, "rightToLeft");
  takeOverSettings(store, JOINED, [OLD]);
  choose(store, JOINED, "longStrip");
  new ReaderSettings(store, JOINED).changeSpeed(9);

  takeOverSettings(store, OLD, [JOINED]);
  takeOverSettings(store, JOINED, [OLD]);
  const settled = new Map(store.values);
  takeOverSettings(store, OLD, [JOINED]);
  takeOverSettings(store, JOINED, [OLD]);

  expect([chosen(store, OLD), chosen(store, JOINED)]).toEqual([
    "rightToLeft",
    "longStrip",
  ]);
  expect(new ReaderSettings(store, OLD).speed).toBe(9);
  expect(store.values).toEqual(settled);
});

test("shows none of a look set aside for the one every series shares", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  new ReaderSettings(store, OLD).applyTo("all");
  const own = new ReaderSettings(store, JOINED);
  own.applyTo("series");

  takeOverSettings(store, JOINED, [OLD]);

  expect(new ReaderSettings(store, JOINED).look).toMatchObject({
    background: "black",
    fit: "screen",
    screensPerMinute: 7,
  });
});

test("keeps the shared speed a series was given", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  new ReaderSettings(store, JOINED).saveSpeedFor("all");

  takeOverSettings(store, JOINED, [OLD]);

  const settings = new ReaderSettings(store, JOINED);
  expect([settings.speed, settings.speedSavedFor]).toEqual([3, "all"]);
});

test("makes a copy cut off after any write whole the next time", () => {
  const whole = memoryStore();
  setEverything(whole, OLD);
  const wanted = everythingShown(whole, OLD);
  const settings = new Map(whole.values);
  takeOverSettings(whole, JOINED, [OLD]);
  const writes = 12;

  const shown = Array.from({ length: writes }, (_, writesLeft) => {
    const store = memoryStore();
    for (const [key, value] of settings) {
      store.values.set(key, value);
    }
    store.writesLeft = writesLeft;
    takeOverSettings(store, JOINED, [OLD]);
    const isMarkedDone =
      store
        .getItem(`omnileaf.seriesTakenOver.${JOINED}`)
        ?.split(" ")
        .includes(OLD) ?? false;
    store.writesLeft = Number.POSITIVE_INFINITY;
    takeOverSettings(store, JOINED, [OLD]);
    return { isMarkedDone, everything: everythingShown(store, JOINED) };
  });

  expect(whole.values.size).toBe(settings.size + writes - 2);
  expect(shown).toEqual(
    Array.from({ length: writes }, () => ({
      isMarkedDone: false,
      everything: wanted,
    })),
  );
});

test("leaves a series that was read page by page as it was when a mode was only found for the one that joins", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, OLD, "rightToLeft", false, "longStrip");
  new SeenOnce(store, stripFoundKey(OLD)).see();
  new SeriesReadingDirection(store, JOINED, null, false);

  takeOverSettings(store, JOINED, [OLD]);

  expect(everythingShown(store, JOINED)).toMatchObject({
    automaticMode: "paged",
    automaticDirection: "leftToRight",
    isStripFoundSeen: false,
  });
});

test("keeps the mode chosen for a series free of what was found for the one that joins", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, OLD, "rightToLeft", true);
  choose(store, JOINED, "automatic");

  takeOverSettings(store, JOINED, [OLD]);

  expect(direction(store, JOINED).automaticMode).toBe("paged");
});

test("takes a mode chosen for the one that joins along into a series that was read", () => {
  const store = memoryStore();
  choose(store, OLD, "longStrip");
  new SeriesReadingDirection(store, JOINED, "rightToLeft", false);

  takeOverSettings(store, JOINED, [OLD]);

  expect(direction(store, JOINED).mode).toBe("longStrip");
});

test("goes by what was found for the first of two joined series alone", () => {
  const store = memoryStore();
  new SeriesReadingDirection(store, OLD, null, false);
  new SeriesReadingDirection(store, OTHER_OLD, null, false, "longStrip");

  takeOverSettings(store, JOINED, [OLD, OTHER_OLD]);

  expect(direction(store, JOINED).automaticMode).toBe("paged");
});

test("has nothing left to take of what a series that joined had taken over itself", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  takeOverSettings(store, JOINED, [OLD]);
  takeOverSettings(store, JOINED_AGAIN, [JOINED]);
  const settled = new Map(store.values);

  takeOverSettings(store, JOINED_AGAIN, [JOINED, OLD]);

  expect(store.values).toEqual(settled);
});

test("leaves a series on the settings every series shares when that was chosen for it", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  new ReaderSettings(store, JOINED).applyTo("all");

  takeOverSettings(store, JOINED, [OLD]);

  expect(new ReaderSettings(store, JOINED).scope).toBe("all");
});

test("goes on saving a series' own speed for it when the one that joins saved its speed for all", () => {
  const store = memoryStore();
  new ReaderSettings(store, OLD).saveSpeedFor("all");
  new ReaderSettings(store, JOINED).changeSpeed(9);

  takeOverSettings(store, JOINED, [OLD]);

  const settings = new ReaderSettings(store, JOINED);
  expect([settings.speed, settings.speedSavedFor]).toEqual([9, "series"]);
});

test("leaves a series at the default speed it was put back to before another joins", () => {
  const store = memoryStore();
  new ReaderSettings(store, OLD).changeSpeed(7);
  const settings = new ReaderSettings(store, JOINED);
  settings.changeSpeed(9);
  settings.useDefaultSpeed();

  takeOverSettings(store, JOINED, [OLD]);

  expect(new ReaderSettings(store, JOINED).speed).toBe(3);
});

test("takes nothing of a second series while the storage is too full for the first", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  choose(store, OTHER_OLD, "leftToRight");
  const refuseLong = (key: string, value: string) => {
    if (key.startsWith("omnileaf.readerSettings.series.")) {
      throw new Error("the storage is full");
    }
    store.values.set(key, value);
  };

  takeOverSettings({ getItem: store.getItem, setItem: refuseLong }, JOINED, [
    OLD,
    OTHER_OLD,
  ]);
  takeOverSettings(store, JOINED, [OLD, OTHER_OLD]);

  expect(everythingShown(store, JOINED)).toEqual(everythingShown(store, OLD));
});

test("touches nothing for a series that took no books over", () => {
  const store = memoryStore();
  setEverything(store, OLD);
  const before = new Map(store.values);

  takeOverSettings(store, JOINED, []);
  takeOverSettings(store, JOINED, [JOINED]);

  expect(store.values).toEqual(before);
});

test("reads and keeps nothing where the web view refuses storage", () => {
  const refusing = {
    getItem: () => {
      throw new Error("the storage is closed");
    },
    setItem: () => {
      throw new Error("the storage is closed");
    },
  };

  expect(() => {
    takeOverSettings(refusing, JOINED, [OLD]);
    takeOverSettings(undefined, JOINED, [OLD]);
  }).not.toThrow();
});

test("keeps a book opened outside the library out of every series", () => {
  const book = { series: JOINED, isInLibrary: false, earlierSeries: [OLD] };

  expect([settingsKeyOf(book), settingsKeyOf(null)]).toEqual(["", ""]);
  expect(settingsKeyOf({ ...book, isInLibrary: true })).toBe(JOINED);
});
