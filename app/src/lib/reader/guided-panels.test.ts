import { expect, test } from "vitest";

import { detectedPanels, framePanel } from "./guided-panels.ts";

const size = { width: 1000, height: 1500 };
const left = { x: 0, y: 100, width: 400, height: 700 };
const right = { ...left, x: 500 };

test("keeps the backend order and refuses invalid rectangles or single panels", () => {
  const layout = { kind: "panels", size, panels: [right, left] } as const;
  expect(detectedPanels({ ...layout, panels: [...layout.panels] })).toEqual(
    layout,
  );
  expect(detectedPanels({ ...layout, panels: [left] })).toBeUndefined();
  expect(
    detectedPanels({ ...layout, panels: [left, { ...right, x: 601 }] }),
  ).toBeUndefined();
  expect(
    detectedPanels({ ...layout, panels: [left, { ...right, y: -1 }] }),
  ).toBeUndefined();
  expect(detectedPanels({ kind: "wholePage", size })).toBeUndefined();
  expect(detectedPanels(null)).toBeUndefined();
});

test("clips and scales the same original image around the chosen panel", () => {
  expect(
    framePanel({ size, rect: right }, { width: 300, height: 350 }),
  ).toEqual({
    viewport: { width: 200, height: 350 },
    image: { width: 500, height: 750 },
    left: -250,
    top: -50,
  });
});
