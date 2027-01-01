import { afterEach, expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { resolvedColour } from "../../../../../tests/components/resolved-colour";

import { followCorePlatform } from "#lib/page/platform.ts";

import Progress from "./progress.svelte";
import type { NativeTrack } from "./tracks.ts";

async function renderBar(
  value: number,
  max = 100,
  track: NativeTrack = "split",
): Promise<HTMLElement> {
  document.documentElement.dataset.theme = "light";
  const screen = await render(Progress, {
    value,
    max,
    track,
    "aria-label": "Reading",
  });
  const bar = screen.getByRole("progressbar", { name: "Reading" }).element();
  if (!(bar instanceof HTMLElement)) {
    throw new Error("the progress bar drew no element");
  }
  return bar;
}

function partsOf(bar: HTMLElement): readonly DOMRect[] {
  return [...bar.children].map((part) => part.getBoundingClientRect());
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
});

test("draws iOS's thin bar as an accent fill on the control fill", async () => {
  followCorePlatform("ios");
  const bar = await renderBar(32);

  const [fill] = [...bar.children];

  expect(getComputedStyle(bar).backgroundColor).toBe(
    "rgba(118, 118, 128, 0.12)",
  );
  expect(fill && getComputedStyle(fill).backgroundColor).toBe(
    "rgb(47, 111, 79)",
  );
  expect(partsOf(bar)[0]?.width).toBeCloseTo(
    bar.getBoundingClientRect().width * 0.32,
    0,
  );
});

test("draws Android's fill and the rest of the track as two pills with a gap", async () => {
  followCorePlatform("android");
  const bar = await renderBar(32);

  const [fill, rest] = [...bar.children];
  const [fillBox, restBox] = partsOf(bar);

  expect(getComputedStyle(bar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(fill && getComputedStyle(fill).backgroundColor).toBe(
    "rgb(50, 106, 77)",
  );
  expect(rest && getComputedStyle(rest).backgroundColor).toBe(
    "rgb(208, 232, 215)",
  );
  expect((restBox?.left ?? 0) - (fillBox?.right ?? 0)).toBeCloseTo(4, 0);
});

test("draws Android's continuous bar as one fill inside the rest of the track", async () => {
  followCorePlatform("android");
  const bar = await renderBar(32, 100, "continuous");

  const parts = partsOf(bar);
  const box = bar.getBoundingClientRect();

  expect(parts).toHaveLength(1);
  expect(getComputedStyle(bar).backgroundColor).toBe("rgb(208, 232, 215)");
  expect(parts[0]?.left).toBeCloseTo(box.left, 0);
  expect(parts[0]?.width).toBeCloseTo(box.width * 0.32, 0);
});

test("fills the whole native bar when there was nothing to do", async () => {
  followCorePlatform("ios");
  const bar = await renderBar(0, 0);

  const fill = partsOf(bar)[0];

  expect(fill?.width).toBeCloseTo(bar.getBoundingClientRect().width, 0);
});

test("starts Android's empty bar at its edge, with no gap before the track", async () => {
  followCorePlatform("android");
  const bar = await renderBar(0);

  const parts = partsOf(bar);

  expect(parts).toHaveLength(1);
  expect(parts[0]?.left).toBeCloseTo(bar.getBoundingClientRect().left, 0);
});

test("runs Android's loading band in the fill colour on the soft accent track", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const screen = await render(Progress, {
    value: null,
    "aria-label": "Finding books",
  });

  const bar = screen
    .getByRole("progressbar", { name: "Finding books" })
    .element();

  const band = bar.firstElementChild;

  expect(getComputedStyle(bar).backgroundColor).toBe("rgb(208, 232, 215)");
  expect(band && getComputedStyle(band).backgroundColor).toBe(
    "rgb(50, 106, 77)",
  );
});

test("splits Android's loading band from the track on each side with a 4px gap when asked", async () => {
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  const screen = await render(Progress, {
    value: null,
    track: "split",
    "aria-label": "Finding books",
  });
  const bar = screen
    .getByRole("progressbar", { name: "Finding books" })
    .element();
  if (!(bar instanceof HTMLElement)) {
    throw new Error("the progress bar drew no element");
  }

  const parts = [...bar.children];
  const boxes = partsOf(bar);

  expect(getComputedStyle(bar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(parts.map((part) => getComputedStyle(part).backgroundColor)).toEqual([
    "rgb(208, 232, 215)",
    "rgb(50, 106, 77)",
    "rgb(208, 232, 215)",
  ]);
  expect([
    (boxes[1]?.left ?? 0) - (boxes[0]?.right ?? 0),
    (boxes[2]?.left ?? 0) - (boxes[1]?.right ?? 0),
  ]).toEqual([4, 4]);
});

test("rests Android's split loading band after a fifth of the track, at 36% of its length", async () => {
  followCorePlatform("android");
  const screen = await render(Progress, {
    value: null,
    track: "split",
    "aria-label": "Finding books",
  });
  const [lead, fill] = screen
    .getByRole("progressbar", { name: "Finding books" })
    .element().children;
  if (!(lead instanceof HTMLElement) || fill === undefined) {
    throw new Error("the loading band drew no parts");
  }
  lead.style.animation = "none";

  expect(getComputedStyle(lead).flexBasis).toBe("20%");
  expect(getComputedStyle(fill).flexBasis).toBe("36%");
});

test.each([
  { theme: "light", accent: "rgb(47, 111, 79)" },
  { theme: "dark", accent: "rgb(127, 203, 157)" },
])(
  "runs Windows's indeterminate bar as a 3 tall accent band with no track in the $theme theme",
  async ({ theme, accent }) => {
    followCorePlatform("windows");
    document.documentElement.dataset.theme = theme;
    const screen = await render(Progress, {
      value: null,
      "aria-label": "Finding books",
      class: "block-progress-thin",
    });

    const bar = screen
      .getByRole("progressbar", { name: "Finding books" })
      .element();
    const band = bar.firstElementChild;

    expect(getComputedStyle(bar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(bar.getBoundingClientRect().height).toBeCloseTo(3, 0);
    expect(band && getComputedStyle(band).backgroundColor).toBe(accent);
    expect(
      Number.parseFloat(band ? getComputedStyle(band).borderTopLeftRadius : ""),
    ).toBeGreaterThanOrEqual(1.5);
  },
);

test.each([
  { theme: "light", accent: "rgb(47, 111, 79)", track: "rgba(0, 0, 0, 0.447)" },
  {
    theme: "dark",
    accent: "rgb(127, 203, 157)",
    track: "rgba(255, 255, 255, 0.545)",
  },
])(
  "draws Windows's determinate bar as a 3 tall accent fill over a 1 tall track in the $theme theme",
  async ({ theme, accent, track }) => {
    followCorePlatform("windows");
    const bar = await renderBar(32);
    document.documentElement.dataset.theme = theme;

    const [fill] = [...bar.children];
    const trackLine = getComputedStyle(bar, "::before");

    expect(bar.getBoundingClientRect().height).toBeCloseTo(3, 0);
    expect(getComputedStyle(bar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(trackLine.height).toBe("1px");
    expect(trackLine.backgroundColor).toBe(track);
    expect(fill && getComputedStyle(fill).backgroundColor).toBe(accent);
    expect(fill?.getBoundingClientRect().height).toBeCloseTo(3, 0);
    expect(
      Number.parseFloat(fill ? getComputedStyle(fill).borderTopLeftRadius : ""),
    ).toBeGreaterThanOrEqual(1.5);
  },
);

test("keeps the other desktop platforms' bar as it was", async () => {
  followCorePlatform("macos");
  const bar = await renderBar(32);

  expect(bar.getBoundingClientRect().height).toBeCloseTo(8, 0);
  expect(getComputedStyle(bar, "::before").content).toBe("none");
});

test("draws Android's bar 4px thick, as the kit draws a linear progress bar", async () => {
  followCorePlatform("android");
  const bar = await renderBar(32);

  expect(bar.getBoundingClientRect().height).toBe(4);
  expect(partsOf(bar).map((part) => part.height)).toEqual([4, 4]);
});

test("keeps iOS's bar 8px thick", async () => {
  followCorePlatform("ios");
  const bar = await renderBar(32);

  expect(bar.getBoundingClientRect().height).toBe(8);
});

test("leaves the rest of Linux's bar in the plain muted fill, in light and in dark", async () => {
  followCorePlatform("linux");

  for (const theme of ["light", "dark"] as const) {
    const bar = await renderBar(32);
    document.documentElement.dataset.theme = theme;

    expect(getComputedStyle(bar).backgroundColor).toBe(
      resolvedColour("--muted", "backgroundColor"),
    );
    document.body.replaceChildren();
  }
});
