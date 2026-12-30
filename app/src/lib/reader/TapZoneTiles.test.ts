import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import type { TapZoneMapping } from "./tap-zone-mapping.ts";
import TapZoneTiles from "./TapZoneTiles.svelte";

const POSITION_NAMES = {
  left: () => "Left",
  middle: () => "Middle",
  right: () => "Right",
};
const LONGER_WORDS_FIRST: TapZoneMapping = {
  left: "previous",
  middle: "controls",
  right: "next",
};
const SHORT_WORDS: TapZoneMapping = {
  left: "controls",
  middle: "controls",
  right: "controls",
};
const NARROWEST = 200;
const WIDEST = 760;
const STEP = 8;
const WIDTHS = Array.from(
  { length: (WIDEST - NARROWEST) / STEP + 1 },
  (_, index) => NARROWEST + index * STEP,
);
const TEXT_SCALES = [1, 1.3, 2] as const;

type Placement = "beside" | "above";

function frame(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        done();
      });
    });
  });
}

async function drawTiles(
  platform: Platform,
  actions: TapZoneMapping,
): Promise<HTMLElement> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  await page.viewport(WIDEST + STEP, 600);
  const { container } = await render(TapZoneTiles, {
    actions,
    positionNames: POSITION_NAMES,
  });
  return container;
}

function placements(container: HTMLElement): Placement[] {
  return [...container.querySelectorAll("li")].map((tile) => {
    const icon = tile.querySelector("[data-icon]")?.getBoundingClientRect();
    const words = tile.querySelector("[data-words]")?.getBoundingClientRect();
    if (icon === undefined || words === undefined) {
      throw new Error("a tile drew no arrow or no words");
    }
    return words.top >= icon.bottom ? "above" : "beside";
  });
}

/** Leaves the list at the widest width that still stacks the arrows. */
async function narrowUntilStacked(container: HTMLElement): Promise<void> {
  for (const width of WIDTHS.toReversed()) {
    container.style.inlineSize = `${String(width)}px`;
    await frame();
    if (placements(container)[0] === "above") {
      return;
    }
  }
  throw new Error("no width stacks the arrows");
}

function longestTile(container: HTMLElement): HTMLElement {
  const tile = container.querySelector("li");
  if (tile === null) {
    throw new Error("the list drew no tile");
  }
  return tile;
}

function roomBesideArrow(container: HTMLElement): number {
  const tile = longestTile(container);
  const { paddingInlineStart, paddingInlineEnd, columnGap } =
    getComputedStyle(tile);
  const taken = [paddingInlineStart, paddingInlineEnd, columnGap].reduce(
    (sum, length) => sum + Number.parseFloat(length),
    tile.querySelector("[data-icon]")?.getBoundingClientRect().width ?? 0,
  );
  return tile.getBoundingClientRect().width - taken;
}

function wordsWidth(container: HTMLElement): number {
  const words =
    longestTile(container).querySelector<HTMLElement>("[data-words]");
  if (words === null) {
    throw new Error("the tile drew no words");
  }
  words.style.whiteSpace = "nowrap";
  words.style.minInlineSize = "max-content";
  const { width } = words.getBoundingClientRect();
  words.removeAttribute("style");
  return width;
}

afterEach(() => {
  document.documentElement.style.removeProperty("--text-scale");
});

describe.each(["android", "ios"] as const)(
  "the tap zones on %s",
  (platform) => {
    test.each(TEXT_SCALES)(
      "place the arrow alike on all three at every width, at %sx text",
      async (scale) => {
        document.documentElement.style.setProperty(
          "--text-scale",
          String(scale),
        );
        const container = await drawTiles(platform, LONGER_WORDS_FIRST);
        const seen = new Map<number, Placement[]>();
        for (const width of WIDTHS) {
          container.style.inlineSize = `${String(width)}px`;
          await frame();
          seen.set(width, placements(container));
        }

        const mixed = [...seen].filter(([, each]) => new Set(each).size > 1);
        expect(mixed).toEqual([]);
        expect(seen.get(WIDEST)).toEqual(["beside", "beside", "beside"]);
      },
    );
  },
);

test("stacks the arrow only once the longest words no longer fit beside it", async () => {
  const container = await drawTiles("android", LONGER_WORDS_FIRST);
  const wasted: number[] = [];
  let stacked = 0;
  for (const width of WIDTHS) {
    container.style.inlineSize = `${String(width)}px`;
    await frame();
    if (placements(container)[0] === "above") {
      stacked += 1;
      if (roomBesideArrow(container) >= wordsWidth(container)) {
        wasted.push(width);
      }
    }
  }

  expect(stacked).toBeGreaterThan(0);
  expect(wasted).toEqual([]);
});

test("goes back beside the words once they are short enough", async () => {
  await page.viewport(WIDEST + STEP, 600);
  document.body.replaceChildren();
  followCorePlatform("android");
  const { container, rerender } = await render(TapZoneTiles, {
    actions: LONGER_WORDS_FIRST,
    positionNames: POSITION_NAMES,
  });
  await narrowUntilStacked(container);

  await rerender({ actions: SHORT_WORDS });
  await frame();
  expect(placements(container)).toEqual(["beside", "beside", "beside"]);
});
