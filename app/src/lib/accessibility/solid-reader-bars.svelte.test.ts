import { afterEach, expect, test } from "vitest";

import type { Contrast } from "#lib/page/display-modes.ts";
import { memoryPreferenceStore } from "#lib/preferences/memory-preference-store.ts";

import { SolidReaderBars } from "./solid-reader-bars.svelte.ts";

function drawnAt(contrast: Contrast | undefined): {
  drawn: Contrast | undefined;
} {
  return { drawn: contrast };
}

afterEach(() => {
  delete document.documentElement.dataset.readerBars;
});

test("leaves the reader's bars see-through until solid bars are chosen", () => {
  const bars = new SolidReaderBars(memoryPreferenceStore(), drawnAt(undefined));

  expect(bars.isChosen).toBe(false);
  expect(bars.isOn).toBe(false);
});

test("keeps solid bars for the next launch once chosen", () => {
  const store = memoryPreferenceStore();
  new SolidReaderBars(store, drawnAt(undefined)).choose(true);

  const next = new SolidReaderBars(store, drawnAt(undefined));

  expect(next.isChosen).toBe(true);
  expect(next.isOn).toBe(true);
});

test("goes back to see-through bars once solid bars are turned off", () => {
  const store = memoryPreferenceStore();
  new SolidReaderBars(store, drawnAt(undefined)).choose(true);
  new SolidReaderBars(store, drawnAt(undefined)).choose(false);

  expect(new SolidReaderBars(store, drawnAt(undefined)).isOn).toBe(false);
});

test.each(["medium", "high"] as const)(
  "keeps the bars solid at %s contrast whatever was chosen",
  (contrast) => {
    const bars = new SolidReaderBars(
      memoryPreferenceStore(),
      drawnAt(contrast),
    );

    expect(bars.isKeptByContrast).toBe(true);
    expect(bars.isOn).toBe(true);
    expect(bars.isChosen).toBe(false);
  },
);

test.each([undefined, "more"] as const)(
  "leaves the choice to the switch at %s contrast",
  (contrast) => {
    const bars = new SolidReaderBars(
      memoryPreferenceStore(),
      drawnAt(contrast),
    );

    expect(bars.isKeptByContrast).toBe(false);
    expect(bars.isOn).toBe(false);
  },
);

test("marks the document while solid bars are chosen", () => {
  const store = memoryPreferenceStore();
  const bars = new SolidReaderBars(store, drawnAt(undefined));
  const mark = () => document.documentElement.dataset.readerBars;

  bars.choose(true);
  expect(mark()).toBe("solid");

  bars.choose(false);
  expect(mark()).toBeUndefined();
});

test("marks a kept choice straight away", () => {
  const store = memoryPreferenceStore();
  new SolidReaderBars(store, drawnAt(undefined)).choose(true);
  delete document.documentElement.dataset.readerBars;

  new SolidReaderBars(store, drawnAt(undefined)).markDocument();

  expect(document.documentElement.dataset.readerBars).toBe("solid");
});

test("tells bars turned off apart from bars never chosen", () => {
  const store = memoryPreferenceStore();
  expect(store.getItem("omnileaf.solidReaderBars")).toBeNull();

  new SolidReaderBars(store, drawnAt(undefined)).choose(false);

  expect(store.getItem("omnileaf.solidReaderBars")).toBe("off");
});

test.each([true, false])(
  "keeps solid bars %s once chosen, whatever the system asks for",
  (isSolid) => {
    const store = memoryPreferenceStore();
    new SolidReaderBars(store, drawnAt(undefined)).choose(isSolid);
    const next = new SolidReaderBars(store, drawnAt(undefined));

    next.followSystem(!isSolid);

    expect(next.isChosen).toBe(isSolid);
    expect(document.documentElement.dataset.readerBars).toBe(
      isSolid ? "solid" : undefined,
    );
  },
);

test("follows the system again once the choice matches it", () => {
  const bars = new SolidReaderBars(memoryPreferenceStore(), drawnAt(undefined));
  bars.followSystem(true);
  bars.choose(false);
  bars.choose(true);

  bars.followSystem(false);

  expect(bars.isChosen).toBe(false);
});
