import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";

import { followCorePlatform } from "#lib/page/platform.ts";

import { SeriesReadingDirection } from "./reading-direction.svelte";
import {
  DEFAULT_LOOK,
  ReaderDefaults,
  ReaderSettings,
  readerSettings,
} from "./reader-settings.svelte";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a1";
const OTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000a2";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

test("reads every series the same way until told otherwise", () => {
  const settings = new ReaderSettings(memoryStore(), SERIES);

  expect([settings.scope, settings.look]).toEqual(["all", DEFAULT_LOOK]);
});

test("changes every series while the settings apply to all of them", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES).change("background", "white");

  const other = new ReaderSettings(store, OTHER_SERIES);

  expect(other.look.background).toBe("white");
});

test("keeps a series' own changes to it once they apply to this series only", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.applyTo("series");
  settings.change("fit", "height");

  const again = new ReaderSettings(store, SERIES);
  const other = new ReaderSettings(store, OTHER_SERIES);

  expect([again.scope, again.look.fit, other.look.fit]).toEqual([
    "series",
    "height",
    "screen",
  ]);
});

test("defaults existing settings to Original when no valid page filter was saved", () => {
  const store = memoryStore();
  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ fit: "width" }),
  );
  store.setItem(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({ pageFilter: "invert(1)" }),
  );

  const settings = new ReaderSettings(store, SERIES, "series");

  expect(settings.look).toMatchObject({
    pageFilter: "original",
    pageTurn: "normal",
  });
});

test("previews and rolls back a filter without writing any settings", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES, "series");

  settings.previewPageFilter("paper");

  expect(settings.visiblePageFilter).toBe("paper");
  expect(settings.look.pageFilter).toBe("original");
  expect(store.values.size).toBe(0);

  settings.cancelPageFilter();

  expect(settings.visiblePageFilter).toBe("original");
  expect(store.values.size).toBe(0);
});

test("applies a filter to the selected scope and inherits it in other series", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.previewPageFilter("paper");
  settings.applyPageFilter();

  settings.applyTo("series");
  settings.previewPageFilter("sepia");
  settings.applyPageFilter();

  expect(new ReaderSettings(store, SERIES).look.pageFilter).toBe("sepia");
  expect(
    new ReaderSettings(store, OTHER_SERIES, "series").look.pageFilter,
  ).toBe("paper");

  settings.previewPageFilter("greyscale");
  settings.applyTo("all");

  expect(settings.visiblePageFilter).toBe("paper");
  expect(new ReaderSettings(store, SERIES, "series").look.pageFilter).toBe(
    "paper",
  );
});

test("cancels back to a saved filter without rewriting it", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.previewPageFilter("highContrast");
  settings.applyPageFilter();
  const saved = [...store.values];

  settings.previewPageFilter("original");
  settings.cancelPageFilter();

  expect(settings.visiblePageFilter).toBe("highContrast");
  expect([...store.values]).toEqual(saved);
});

test("follows the shared settings again once they apply to all series", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.applyTo("series");
  settings.change("layout", "two");

  settings.applyTo("all");

  expect(settings.look.layout).toBe("automatic");
});

test("reads settings it can't make sense of as the defaults", () => {
  const store = memoryStore();
  store.values.set("omnileaf.readerSettings.all", "{not json");
  store.values.set(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({ fit: "sideways", background: 3 }),
  );
  store.values.set(`omnileaf.readerSettings.scope.${SERIES}`, "series");

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.look).toEqual(DEFAULT_LOOK);
});

test("remembers original size separately from the shared and series fits", () => {
  const store = memoryStore();
  const shared = new ReaderDefaults(store);
  shared.change("fit", "original");
  const series = new ReaderSettings(store, SERIES);
  series.applyTo("series");
  series.change("fit", "height");

  const reloaded = new ReaderSettings(store, SERIES);

  expect(reloaded.look.fit).toBe("height");
  expect(new ReaderSettings(store, OTHER_SERIES).look.fit).toBe("original");
  reloaded.applyTo("all");
  expect(reloaded.look.fit).toBe("original");
  reloaded.change("fit", "width");
  reloaded.applyTo("series");
  reloaded.change("fit", "original");
  expect(new ReaderSettings(store, SERIES).look.fit).toBe("original");
  expect(new ReaderDefaults(store).look.fit).toBe("width");
});

test("starts new readers at Normal and remembers an explicit speed", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  expect(settings.look.pageTurn).toBe("normal");

  settings.change("pageTurn", "fast");

  expect(new ReaderSettings(store, OTHER_SERIES).look.pageTurn).toBe("fast");
});

const ALL = "omnileaf.readerSettings.all";
const OWN = `omnileaf.readerSettings.series.${SERIES}`;
const LOOK_FROM_BEFORE_SPEEDS = {
  layout: "automatic",
  fit: "width",
  background: "black",
  controls: "dark",
  light: { isOn: false, brightness: 80, warmth: 20 },
  keepsScreenOn: true,
  cropsBorders: false,
  turnsPagesWithVolumeKeys: false,
  tapZones: "edges",
  pageTurn: "instant",
  tapToScroll: "topAndBottom",
  autoScrollSpeed: "myPace",
  screensPerMinute: 3,
  pausesAtEnd: true,
};
const LOOK_SINCE_SPEEDS = {
  ...DEFAULT_LOOK,
  fit: "width",
  pageTurn: "instant",
};

const LEFT_ON_INSTANT: readonly {
  readonly form: string;
  readonly stored: Readonly<Record<string, string>>;
}[] = [
  {
    form: "a guide seen and nothing set",
    stored: { "omnileaf.readerGuide.leftToRight": "seen" },
  },
  {
    form: "only the tap guide turned off",
    stored: { "omnileaf.readerHints.tapGuide": "off" },
  },
  {
    form: "only a reading mode for new series",
    stored: { "omnileaf.readingMode.newSeries": "rightToLeft" },
  },
  {
    form: "only another series' settings",
    stored: {
      [`omnileaf.readerSettings.series.${OTHER_SERIES}`]: JSON.stringify({
        fit: "height",
        pageTurn: "instant",
      }),
    },
  },
  {
    form: "shared settings from before page turns could be set",
    stored: { [ALL]: JSON.stringify({ fit: "width" }) },
  },
  {
    form: "shared settings from before the speeds",
    stored: { [ALL]: JSON.stringify(LOOK_FROM_BEFORE_SPEEDS) },
  },
  {
    form: "shared settings since the speeds",
    stored: { [ALL]: JSON.stringify(LOOK_SINCE_SPEEDS) },
  },
];

function updatedStore(stored: Readonly<Record<string, string>>) {
  for (const [key, value] of Object.entries(stored)) {
    localStorage.setItem(key, value);
  }
  return localStorage;
}

for (const { form, stored } of LEFT_ON_INSTANT) {
  test(`moves to Normal after an update from ${form}`, () => {
    const store = updatedStore(stored);

    expect(new ReaderSettings(store, SERIES).look.pageTurn).toBe("normal");
    expect(new ReaderDefaults(store).look.pageTurn).toBe("normal");
  });

  test(`keeps Instant set again in the reader after an update from ${form}`, () => {
    const store = updatedStore(stored);
    new ReaderSettings(store, SERIES).change("pageTurn", "instant");
    new ReaderSettings(store, SERIES).change("background", "white");

    expect(new ReaderSettings(store, OTHER_SERIES).look.pageTurn).toBe(
      "instant",
    );
    expect(new ReaderDefaults(store).look.pageTurn).toBe("instant");
  });

  test(`keeps Instant set again in Settings after an update from ${form}`, () => {
    const store = updatedStore(stored);
    new ReaderDefaults(store).change("pageTurn", "instant");
    new ReaderDefaults(store).change("fit", "height");

    expect(new ReaderSettings(store, SERIES).look.pageTurn).toBe("instant");
    expect(new ReaderDefaults(store).look.pageTurn).toBe("instant");
  });
}

test("stays at Normal once another setting is changed after the update", () => {
  const store = updatedStore({ [ALL]: JSON.stringify(LOOK_SINCE_SPEEDS) });
  new ReaderDefaults(store).change("background", "white");

  expect(new ReaderDefaults(store).look).toEqual({
    ...DEFAULT_LOOK,
    fit: "width",
    background: "white",
  });
});

test("keeps Instant set by a new reader", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES).change("pageTurn", "instant");

  expect(new ReaderSettings(store, OTHER_SERIES).look.pageTurn).toBe("instant");
});

test("keeps Instant chosen for one series before the update", () => {
  const store = updatedStore({
    [ALL]: JSON.stringify(LOOK_SINCE_SPEEDS),
    [OWN]: JSON.stringify({ pageTurn: "instant" }),
    [`omnileaf.readerSettings.scope.${SERIES}`]: "series",
  });

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.look.pageTurn).toBe("instant");
  settings.applyTo("all");
  expect(settings.look.pageTurn).toBe("normal");
});

for (const pageTurn of ["fast", "normal", "slow", "slide"] as const) {
  test(`keeps ${pageTurn} chosen before the update`, () => {
    const store = updatedStore({
      [ALL]: JSON.stringify({ ...LOOK_SINCE_SPEEDS, pageTurn }),
    });

    expect(new ReaderDefaults(store).look.pageTurn).toBe(pageTurn);
  });
}

test("inherits the shared speed for a partial series look", () => {
  const store = memoryStore();
  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ pageTurn: "slow" }),
  );
  store.setItem(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({ fit: "width" }),
  );

  const settings = new ReaderSettings(store, SERIES, "series");

  expect(settings.look.pageTurn).toBe("slow");
});

test("leaves a fresh profile unwritten when reader settings are only read", () => {
  expect(readerSettings(SERIES).look.pageTurn).toBe("normal");
  expect(localStorage.getItem("omnileaf.readerSettings.all")).toBeNull();
});

test("leaves the volume keys to the volume until turned on", () => {
  const settings = new ReaderSettings(memoryStore(), SERIES);

  expect([
    DEFAULT_LOOK.turnsPagesWithVolumeKeys,
    settings.look.turnsPagesWithVolumeKeys,
  ]).toEqual([false, false]);
});

test("remembers turning pages with the volume keys for every series", () => {
  const store = memoryStore();
  store.values.set(
    "omnileaf.readerSettings.all",
    JSON.stringify({ turnsPagesWithVolumeKeys: true }),
  );

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.look.turnsPagesWithVolumeKeys).toBe(true);
});

test("keeps a series' own volume keys choice over every series'", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.applyTo("series");
  settings.change("turnsPagesWithVolumeKeys", true);

  const again = new ReaderSettings(store, SERIES);
  const other = new ReaderSettings(store, OTHER_SERIES);

  expect([
    again.look.turnsPagesWithVolumeKeys,
    other.look.turnsPagesWithVolumeKeys,
  ]).toEqual([true, false]);
});

test("changes the volume keys for every series from Settings › Reader", () => {
  const store = memoryStore();
  new ReaderDefaults(store).change("turnsPagesWithVolumeKeys", true);

  const settings = new ReaderSettings(store, OTHER_SERIES);

  expect(settings.look.turnsPagesWithVolumeKeys).toBe(true);
});

test("starts the long strip at 3 screens a minute, leaving a stored pages a minute behind", () => {
  const store = memoryStore();
  store.values.set(
    "omnileaf.readerSettings.all",
    JSON.stringify({ pagesPerMinute: 5 }),
  );

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.look.screensPerMinute).toBe(3);
});

test("keeps a whole number of screens a minute from 1 to 12", () => {
  const read = [1, 12, 13, 0, 2.5].map((screensPerMinute) => {
    const store = memoryStore();
    store.values.set(
      "omnileaf.readerSettings.all",
      JSON.stringify({ screensPerMinute }),
    );
    return new ReaderSettings(store, SERIES).look.screensPerMinute;
  });

  expect(read).toEqual([1, 12, 3, 3, 3]);
});

test("keeps a series' own speed over every series' while the look applies to all of them", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES).changeSpeed(5);

  const again = new ReaderSettings(store, SERIES);
  const other = new ReaderSettings(store, OTHER_SERIES);

  expect([
    again.scope,
    again.speed,
    again.look.screensPerMinute,
    other.speed,
  ]).toEqual(["all", 5, 5, 3]);
});

test("starts series with no speed of their own at the speed Settings › Reader sets, leaving a series' own", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES).changeSpeed(5);

  new ReaderDefaults(store).change("screensPerMinute", 8);

  expect([
    new ReaderSettings(store, SERIES).speed,
    new ReaderSettings(store, OTHER_SERIES).speed,
  ]).toEqual([5, 8]);
});

test("keeps a speed change on a series with no speed of its own to that series", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);

  settings.changeSpeed(4);

  expect([
    new ReaderSettings(store, SERIES).speed,
    new ReaderSettings(store, OTHER_SERIES).speed,
  ]).toEqual([4, 3]);
});

test("saves the speed for every series once All series is chosen", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.changeSpeed(5);
  settings.saveSpeedFor("all");

  settings.changeSpeed(7);

  expect([
    settings.speed,
    new ReaderSettings(store, SERIES).speed,
    new ReaderSettings(store, OTHER_SERIES).speed,
  ]).toEqual([7, 7, 7]);
});

test("drops the series' own speed once All series is chosen", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.changeSpeed(5);

  settings.saveSpeedFor("all");
  new ReaderDefaults(store).change("screensPerMinute", 9);

  expect(new ReaderSettings(store, SERIES).speed).toBe(9);
});

test("keeps the speed it shows for this series once This series is chosen again", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.saveSpeedFor("all");

  settings.saveSpeedFor("series");
  new ReaderDefaults(store).change("screensPerMinute", 9);

  expect(new ReaderSettings(store, SERIES).speed).toBe(3);
});

test("remembers All series for the series it was chosen in", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES).saveSpeedFor("all");

  expect([
    new ReaderSettings(store, SERIES).speedSavedFor,
    new ReaderSettings(store, OTHER_SERIES).speedSavedFor,
  ]).toEqual(["all", "series"]);
});

test("leaves a series with no look of its own unsaved when every series' speed changes", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.saveSpeedFor("all");

  settings.changeSpeed(4);

  expect(store.values.has(`omnileaf.readerSettings.series.${SERIES}`)).toBe(
    false,
  );
});

test("goes back to every series' speed with Use the default", () => {
  const store = memoryStore();
  const settings = new ReaderSettings(store, SERIES);
  settings.applyTo("series");
  settings.changeSpeed(8);

  settings.useDefaultSpeed();

  expect([settings.speed, new ReaderSettings(store, SERIES).speed]).toEqual([
    3, 3,
  ]);
});

test("reads a series' stored speed outside 1 to 12 as none", () => {
  const store = memoryStore();
  store.values.set(
    "omnileaf.readerSettings.all",
    JSON.stringify({ screensPerMinute: 5 }),
  );
  store.values.set(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({ screensPerMinute: 13 }),
  );

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.speed).toBe(5);
});

test("offers every series' speed as the default while the series has its own", () => {
  const store = memoryStore();
  new ReaderDefaults(store).change("screensPerMinute", 6);
  const settings = new ReaderSettings(store, SERIES);

  settings.changeSpeed(2);

  expect([settings.speed, settings.defaultSpeed]).toEqual([2, 6]);
});

test("remembers the scope a change was made under, whatever the next start would be", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES, "series").change("background", "grey");

  const reopened = new ReaderSettings(store, SERIES, "all");

  expect([reopened.scope, reopened.look.background]).toEqual([
    "series",
    "grey",
  ]);
});

test("remembers All series once a change is made under it, whatever the next start would be", () => {
  const store = memoryStore();
  new ReaderSettings(store, SERIES, "all").change("background", "white");

  const reopened = new ReaderSettings(store, SERIES, "series");

  expect([reopened.scope, reopened.look.background]).toEqual(["all", "white"]);
});

test("stores nothing for a series only opened", () => {
  const store = memoryStore();

  const look = new ReaderSettings(store, SERIES, "series").look;

  expect(look).toEqual(DEFAULT_LOOK);
  expect(store.values.size).toBe(0);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  localStorage.clear();
});

test("starts a series nobody has set on This series on an Android phone", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);

  expect(readerSettings(SERIES).scope).toBe("series");
});

test("starts a book outside the library on All series on an Android phone", async () => {
  followCorePlatform("android");
  await page.viewport(400, 800);

  expect(readerSettings("").scope).toBe("all");
});

test("shows page counts for new readers and older stored looks", () => {
  const store = memoryStore();
  expect(new ReaderSettings(store, SERIES).look.showsPageCount).toBe(true);

  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ fit: "width" }),
  );
  const { showsPageCount, fit, pageTurn } = new ReaderSettings(store, SERIES)
    .look;

  expect({ showsPageCount, fit, pageTurn }).toEqual({
    showsPageCount: true,
    fit: "width",
    pageTurn: "normal",
  });
});

test("inherits page count visibility and restores an explicit series override", () => {
  const store = memoryStore();
  new ReaderDefaults(store).change("showsPageCount", false);
  const settings = new ReaderSettings(store, SERIES, "series");
  expect(settings.look.showsPageCount).toBe(false);

  settings.change("showsPageCount", true);
  const reopened = new ReaderSettings(store, SERIES);

  expect(reopened.look.showsPageCount).toBe(true);
  expect(new ReaderSettings(store, OTHER_SERIES).look.showsPageCount).toBe(
    false,
  );
  reopened.applyTo("all");
  expect(reopened.look.showsPageCount).toBe(false);
  reopened.applyTo("series");
  expect(reopened.look.showsPageCount).toBe(true);
});

test("ignores malformed page count values without discarding other settings", () => {
  const store = memoryStore();
  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ showsPageCount: "false", background: "grey" }),
  );
  expect(new ReaderSettings(store, SERIES).look.showsPageCount).toBe(true);
  new ReaderDefaults(store).change("showsPageCount", false);
  store.setItem(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({ showsPageCount: 1, fit: "height" }),
  );

  const { showsPageCount, background, fit } = new ReaderSettings(
    store,
    SERIES,
    "series",
  ).look;

  expect({ showsPageCount, background, fit }).toEqual({
    showsPageCount: false,
    background: "grey",
    fit: "height",
  });
});

test("reads a saved custom arrangement and ignores a series arrangement with duplicate actions", () => {
  const store = memoryStore();
  const customTapZones = {
    left: "controls",
    middle: "previous",
    right: "next",
  };
  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ tapZones: "custom", customTapZones }),
  );
  store.setItem(
    `omnileaf.readerSettings.series.${SERIES}`,
    JSON.stringify({
      customTapZones: { left: "next", middle: "previous", right: "next" },
    }),
  );
  store.setItem(`omnileaf.readerSettings.scope.${SERIES}`, "series");

  expect(new ReaderDefaults(store).look).toMatchObject({
    tapZones: "custom",
    customTapZones,
  });
  expect(new ReaderSettings(store, SERIES).look).toMatchObject({
    tapZones: "custom",
    customTapZones,
  });
});

test("uses the folder preset before the global default, also once set back to Automatic", () => {
  const store = memoryStore();
  store.setItem("omnileaf.readingMode.newSeries", "rightToLeft");

  const inherited = new SeriesReadingDirection(
    store,
    SERIES,
    null,
    false,
    "longStrip",
  );

  expect(inherited.mode).toBe("longStrip");
  inherited.choose("leftToRight");
  inherited.choose("automatic");
  const reopened = new SeriesReadingDirection(store, SERIES, null, false);
  expect(reopened.choice).toBe("automatic");
  expect(reopened.mode).toBe("longStrip");
  expect(
    new SeriesReadingDirection(store, OTHER_SERIES, null, null).direction,
  ).toBe("rightToLeft");
});

test("keeps an inherited preset after opening another copy and detects order for folder Automatic", () => {
  const store = memoryStore();
  store.setItem("omnileaf.readingMode.newSeries", "longStrip");

  const initial = new SeriesReadingDirection(
    store,
    SERIES,
    "rightToLeft",
    false,
    "automatic",
  );
  const alternate = new SeriesReadingDirection(
    store,
    SERIES,
    null,
    false,
    "leftToRight",
  );

  expect(initial.direction).toBe("rightToLeft");
  expect(initial.mode).toBe("paged");
  expect(alternate.choice).toBe("automatic");
  expect(alternate.direction).toBe("rightToLeft");
});

test("uses the normal Automatic fallback with no direction or strip metadata", () => {
  const store = memoryStore();
  store.setItem("omnileaf.readingMode.newSeries", "rightToLeft");

  const reading = new SeriesReadingDirection(
    store,
    SERIES,
    null,
    null,
    "automatic",
  );

  expect(reading.direction).toBe("leftToRight");
  expect(reading.mode).toBe("paged");
});

test("keeps the global fallback on a series opened before its folder had a preset", () => {
  const store = memoryStore();
  store.setItem("omnileaf.readingMode.newSeries", "rightToLeft");
  new SeriesReadingDirection(store, SERIES, null, false);

  const reading = new SeriesReadingDirection(
    store,
    SERIES,
    null,
    false,
    "leftToRight",
  );

  expect(reading.direction).toBe("rightToLeft");
});

test("rounds a saved brightness and warmth to what their sliders can show", () => {
  const store = memoryStore();
  store.setItem(
    "omnileaf.readerSettings.all",
    JSON.stringify({ light: { isOn: false, brightness: 80.5, warmth: 20.4 } }),
  );

  const settings = new ReaderSettings(store, SERIES);

  expect(settings.look.light).toEqual({
    isOn: false,
    brightness: 81,
    warmth: 20,
  });
});
