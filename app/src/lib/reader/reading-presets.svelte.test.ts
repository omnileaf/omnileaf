import { expect, test } from "vitest";

import {
  DEFAULT_LOOK,
  ReaderSettings,
  type SettingsScope,
} from "./reader-settings.svelte.ts";
import { SeriesReadingDirection } from "./reading-direction.svelte.ts";
import {
  applyPreset,
  BUILT_IN_PRESETS,
  isPresetShown,
  leavePreset,
  type ReadingPreset,
  ReadingPresets,
  shownPreset,
  tryPreset,
} from "./reading-presets.svelte.ts";

const SERIES = "0190a3e4-0000-8000-8000-0000000000a1";
const OTHER_SERIES = "0190a3e4-0000-8000-8000-0000000000a2";
const PRESETS = "omnileaf.readingPresets";
const ALL = "omnileaf.readerSettings.all";
const NEW_SERIES = "omnileaf.readingMode.newSeries";
const SCANS = {
  mode: "rightToLeft",
  look: {
    layout: "two",
    fit: "original",
    background: "grey",
    pageFilter: "sepia",
  },
} as const satisfies ReadingPreset;
/** Every setting a preset leaves alone, each away from its default. */
const LEFT_ALONE = {
  controls: "matchApp",
  light: { isOn: true, brightness: 40, warmth: 60 },
  keepsScreenOn: false,
  cropsBorders: true,
  showsPageCount: false,
  turnsPagesWithVolumeKeys: true,
  tapZones: "custom",
  customTapZones: { left: "next", middle: "previous", right: "controls" },
  pageTurn: "slide",
  tapToScroll: "off",
  autoScrollSpeed: "set",
  screensPerMinute: 7,
  pausesAtEnd: false,
} as const;

function memoryStore(entries: Readonly<Record<string, unknown>> = {}) {
  const values = new Map(
    Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]),
  );
  return {
    values,
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

type Store = ReturnType<typeof memoryStore>;

function reader(store: Store, series = SERIES, scope?: SettingsScope) {
  return {
    settings: new ReaderSettings(store, series, scope),
    reading: new SeriesReadingDirection(store, series, null, false),
  };
}

function seen(target: ReturnType<typeof reader>) {
  const { settings, reading } = target;
  return {
    look: settings.look,
    scope: settings.scope,
    filter: settings.visiblePageFilter,
    isFilterTried: settings.hasPageFilterPreview,
    choice: reading.choice,
    direction: reading.direction,
    mode: reading.mode,
  };
}

test.each([
  ["　 ", "blank"],
  ["​", "blank"],
  ["Manga", "taken"],
  ["Ｍanga​", "taken"],
  ["evening  SCANS", "taken"],
  ["Evening", undefined],
] as const)("names a preset %j: %s", (name, problem) => {
  const presets = new ReadingPresets(memoryStore());
  presets.save(" Evening scans ", SCANS);

  expect(presets.nameProblem(name, ["Manga"])).toBe(problem);
});

test("keeps saved presets for the next time and forgets a deleted one", () => {
  const store = memoryStore();
  new ReadingPresets(store).save(" Evening scans ", SCANS);

  const reopened = new ReadingPresets(store);
  expect(reopened.saved).toEqual([{ name: "Evening scans", preset: SCANS }]);
  reopened.delete("Evening scans");

  expect(new ReadingPresets(store).saved).toEqual([]);
});

test("keeps a preset saved elsewhere in the meantime", () => {
  const store = memoryStore();
  const presets = new ReadingPresets(store);
  new ReadingPresets(store).save("Evening scans", SCANS);

  presets.save("Late scans", SCANS);

  expect(new ReadingPresets(store).saved.map(({ name }) => name)).toEqual([
    "Evening scans",
    "Late scans",
  ]);
});

test("loads a preset saved with fewer settings and leaves the missing ones as they are", () => {
  const store = memoryStore({
    [PRESETS]: [{ name: "Early scans", preset: { fit: "width" } }],
    [ALL]: SCANS.look,
  });
  const target = reader(store);
  target.reading.choose("rightToLeft");
  const before = seen(target);
  const [early] = new ReadingPresets(store).saved;

  expect(early?.preset).toEqual({ look: { fit: "width" } });
  if (early !== undefined) {
    applyPreset(target, early.preset);
  }

  expect(seen(target)).toEqual({
    ...before,
    look: { ...before.look, fit: "width" },
  });
});

test.each([
  ["a value", { ...SCANS.look, fit: "poster" }],
  ["a reading mode", { ...SCANS.look, mode: "spiral" }],
  ["a setting", { ...SCANS.look, hologram: 90 }],
  ["a setting presets don't carry", { ...SCANS.look, cropsBorders: true }],
  ["no setting", {}],
  ["a broken setting", { ...SCANS.look, layout: { pages: 2 } }],
] as const)(
  "doesn't offer a preset naming %s it doesn't know, and keeps it stored",
  (_, preset) => {
    const later = { name: "Later scans", preset };
    const store = memoryStore({ [PRESETS]: [later] });
    const presets = new ReadingPresets(store);

    expect(presets.saved).toEqual([]);
    expect(presets.nameProblem("later scans", [])).toBe("taken");
    presets.save("Evening scans", SCANS);
    presets.delete("Evening scans");

    expect(JSON.parse(store.values.get(PRESETS) ?? "")).toEqual([later]);
  },
);

test.each([
  "{",
  "null",
  '"scans"',
  '[null, 3, {}, {"name": 4}, {"name": "Scans"}, {"name": " ", "preset": {}}]',
])("reads damaged stored presets %j as none", (text) => {
  const store = memoryStore();
  store.setItem(PRESETS, text);

  expect(new ReadingPresets(store).saved).toEqual([]);
});

test("offers a name stored twice once", () => {
  const { mode, look } = SCANS;
  const twice = { name: "Evening scans", preset: { mode, ...look } };

  expect(
    new ReadingPresets(memoryStore({ [PRESETS]: [twice, twice] })).saved,
  ).toHaveLength(1);
});

test.each(["series", "all"] as const)(
  "shows a tried preset without keeping it, and leaves everything as it was with settings for %s",
  (scope) => {
    const store = memoryStore({ [ALL]: LEFT_ALONE });
    const target = reader(store);
    target.settings.applyTo(scope);
    target.settings.change("fit", "height");
    target.settings.previewPageFilter("paper");
    target.reading.choose("longStrip");
    const [before, stored] = [seen(target), [...store.values]];

    tryPreset(target, SCANS);
    expect(seen(target)).toEqual({
      ...before,
      look: { ...before.look, ...SCANS.look },
      filter: "sepia",
      choice: "rightToLeft",
      direction: "rightToLeft",
      mode: "paged",
    });
    expect(target.settings.isTryingPreset).toBe(true);
    expect(target.reading.keptMode).toBe("longStrip");
    expect(target.reading.keptDirection).toBe("leftToRight");
    expect([...store.values]).toEqual(stored);

    leavePreset(target);
    expect(seen(target)).toEqual(before);
    expect(target.settings.isTryingPreset).toBe(false);
    expect([...store.values]).toEqual(stored);
  },
);

test("applies a preset to this series only while settings apply to this series", () => {
  const store = memoryStore({ [ALL]: LEFT_ALONE });
  const target = reader(store);
  target.settings.applyTo("series");
  const other = seen(reader(store, OTHER_SERIES));

  tryPreset(target, SCANS);
  applyPreset(target, SCANS);

  const reopened = seen(reader(store));
  expect(reopened).toEqual(seen(target));
  expect(reopened.look).toEqual({ ...LEFT_ALONE, ...SCANS.look });
  expect(reopened.choice).toBe("rightToLeft");
  expect(seen(reader(store, OTHER_SERIES))).toEqual(other);
});

test("applies a preset to every series while keeping the choices other series made", () => {
  const store = memoryStore({ [ALL]: LEFT_ALONE });
  const other = reader(store, OTHER_SERIES);
  other.settings.applyTo("series");
  other.settings.change("background", "white");
  other.reading.choose("longStrip");
  const target = reader(store);
  target.reading.choose("leftToRight");

  applyPreset(target, SCANS);

  expect(seen(reader(store))).toEqual(seen(target));
  expect(target.reading.choice).toBe("rightToLeft");
  const fresh = reader(store, "new");
  expect(fresh.settings.look).toEqual({ ...LEFT_ALONE, ...SCANS.look });
  expect(fresh.reading.choice).toBe("automatic");
  expect(fresh.reading.direction).toBe("rightToLeft");
  const kept = reader(store, OTHER_SERIES);
  expect(kept.settings.look.background).toBe("white");
  expect(kept.reading.choice).toBe("longStrip");
});

test.each(["comics", "wideScans"] as const)(
  "leaves a series that reads right to left as its book says when %s applies to every series",
  (preset) => {
    const store = memoryStore();
    const following = (): SeriesReadingDirection =>
      new SeriesReadingDirection(store, OTHER_SERIES, "rightToLeft", false);
    expect(following().direction).toBe("rightToLeft");

    applyPreset(reader(store), BUILT_IN_PRESETS[preset]);

    expect(following().choice).toBe("automatic");
    expect(following().direction).toBe("rightToLeft");
    expect(following().mode).toBe("paged");
    expect(store.values.get(NEW_SERIES)).toBe("leftToRight");
  },
);

test("leaves the mode for new series alone while settings apply to this series or the preset has no mode", () => {
  const store = memoryStore();
  const target = reader(store);
  applyPreset(target, { look: SCANS.look });
  target.settings.applyTo("series");
  applyPreset(target, SCANS);

  expect(store.values.has(NEW_SERIES)).toBe(false);
});

test.each(["rightToLeft", "longStrip"] as const)(
  "keeps %s for new series once a preset leaving the mode to the app applies to all, as its preview showed",
  (newSeries) => {
    const store = memoryStore();
    store.setItem(NEW_SERIES, newSeries);
    const target = reader(store);
    const before = [target.reading.mode, target.reading.direction];
    const preset = { mode: "automatic", look: {} } as const;

    tryPreset(target, preset);
    expect([target.reading.mode, target.reading.direction]).toEqual(before);
    applyPreset(target, preset);

    expect(target.reading.choice).toBe("automatic");
    expect(store.values.get(NEW_SERIES)).toBe(newSeries);
    for (const { reading } of [
      target,
      reader(store),
      reader(store, OTHER_SERIES),
    ]) {
      expect([reading.mode, reading.direction]).toEqual(before);
    }
  },
);

test("takes a chosen series back to Automatic with a preset leaving the mode to the app", () => {
  const store = memoryStore();
  store.setItem(NEW_SERIES, "rightToLeft");
  const target = reader(store);
  target.reading.choose("leftToRight");

  applyPreset(target, { mode: "automatic", look: {} });

  expect(reader(store).reading.choice).toBe("automatic");
  expect(reader(store).reading.direction).toBe("rightToLeft");
});

test("saves the mode a series follows by default, but leaves one its books say to the app", () => {
  const store = memoryStore();
  store.setItem(NEW_SERIES, "longStrip");
  const { settings, reading } = reader(store);
  expect(shownPreset({ settings, reading }).mode).toBe("longStrip");
  reading.choose("automatic");
  expect(shownPreset({ settings, reading }).mode).toBe("automatic");

  const written = (): SeriesReadingDirection =>
    new SeriesReadingDirection(store, OTHER_SERIES, "rightToLeft", false);
  expect(shownPreset({ settings, reading: written() }).mode).toBe("longStrip");
  store.setItem(NEW_SERIES, "rightToLeft");
  expect(shownPreset({ settings, reading: written() }).mode).toBe("automatic");
});

test.each(["rightToLeft", "longStrip"] as const)(
  "leaves %s to the app when the folder names it, so applying to all keeps the mode for new series",
  (folderMode) => {
    const store = memoryStore();
    store.setItem(NEW_SERIES, "leftToRight");
    const target = {
      settings: new ReaderSettings(store, SERIES),
      reading: new SeriesReadingDirection(
        store,
        SERIES,
        null,
        false,
        folderMode,
      ),
    };
    const before = [target.reading.mode, target.reading.direction];
    const saved = shownPreset(target);
    expect(saved.mode).toBe("automatic");

    target.settings.applyTo("all");
    applyPreset(target, saved);

    expect(store.values.get(NEW_SERIES)).toBe("leftToRight");
    expect([target.reading.mode, target.reading.direction]).toEqual(before);
  },
);

test("keeps a filter still being tried unless the applied preset brings its own", () => {
  const { settings, reading } = reader(memoryStore());
  settings.previewPageFilter("paper");

  applyPreset({ settings, reading }, { look: { fit: "width" } });
  expect(settings.visiblePageFilter).toBe("paper");
  applyPreset({ settings, reading }, SCANS);

  expect(settings.visiblePageFilter).toBe("sepia");
  expect(settings.hasPageFilterPreview).toBe(false);
});

test("saves what the reader sees, and only the settings a preset carries", () => {
  const target = reader(memoryStore({ [ALL]: LEFT_ALONE }));
  target.settings.change("fit", "width");
  target.settings.previewPageFilter("paper");
  target.reading.choose("longStrip");

  expect(shownPreset(target)).toEqual({
    mode: "longStrip",
    look: {
      layout: "automatic",
      fit: "width",
      background: "black",
      pageFilter: "paper",
    },
  });
});

test("decides for every reader setting whether a preset carries it", () => {
  expect(
    [...Object.keys(LEFT_ALONE), ...Object.keys(SCANS.look)].toSorted(),
  ).toEqual(Object.keys(DEFAULT_LOOK).toSorted());
});

test("counts a preset as shown by the settings it carries", () => {
  const target = reader(memoryStore({ [ALL]: LEFT_ALONE }));
  target.reading.choose("leftToRight");
  const shown = shownPreset(target);

  expect(isPresetShown(BUILT_IN_PRESETS.comics, shown)).toBe(true);
  expect(isPresetShown(BUILT_IN_PRESETS.manga, shown)).toBe(false);
  expect(isPresetShown(BUILT_IN_PRESETS.wideScans, shown)).toBe(false);
  expect(isPresetShown({ look: { fit: "screen" } }, shown)).toBe(true);
});
