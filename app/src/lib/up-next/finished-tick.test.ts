import { afterEach, expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import checkCircle from "#lib/icons/material-symbols/check_circle.svg?raw";

import { BookFinish } from "./book-finish.svelte.ts";
import FinishedTick from "./FinishedTick.svelte";

const DRAWN_PX = 240;
const RGBA = 4;
const ALPHA = 3;
const HALF_INKED = 128;
const EDGE = 64;

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

async function inkOf(svg: string): Promise<number[]> {
  const picture = new Image(DRAWN_PX, DRAWN_PX);
  picture.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = DRAWN_PX;
  canvas.height = DRAWN_PX;
  const brush = canvas.getContext("2d");
  if (brush === null) {
    throw new Error("the canvas gave no brush");
  }
  brush.drawImage(picture, 0, 0, DRAWN_PX, DRAWN_PX);
  const { data } = brush.getImageData(0, 0, DRAWN_PX, DRAWN_PX);
  return [...data].filter((_, at) => at % RGBA === ALPHA);
}

function asDrawnNow(tick: SVGElement): string {
  const copy = tick.cloneNode(true) as SVGElement;
  const live = [...tick.children];
  for (const [at, part] of [...copy.children].entries()) {
    const of = live[at];
    if (of instanceof SVGElement && part instanceof SVGElement) {
      const { transform, transformOrigin, opacity } = getComputedStyle(of);
      Object.assign(part.style, { transform, transformOrigin, opacity });
    }
  }
  return new XMLSerializer().serializeToString(copy);
}

function tickIn(container: Element): SVGElement {
  const tick = container.querySelector("svg");
  if (tick === null) {
    throw new Error("no tick is drawn");
  }
  return tick;
}

function inked(ink: readonly number[]): number {
  return ink.filter((alpha) => alpha >= HALF_INKED).length;
}

function strayInk(ink: readonly number[], shipped: readonly number[]): number {
  return ink.filter((alpha, at) => alpha - (shipped[at] ?? 0) > EDGE).length;
}

test("draws the tick the app ships for a finished book", async () => {
  const finish = new BookFinish(() => "fades");
  const { container } = await render(FinishedTick, { finish });

  const drawn = await inkOf(asDrawnNow(tickIn(container)));
  const shipped = await inkOf(checkCircle);

  expect(inked(shipped)).toBeGreaterThan(0);
  expect(strayInk(drawn, shipped)).toBe(0);
  expect(strayInk(shipped, drawn)).toBe(0);
});

test("keeps to that tick's outline while it draws itself", async () => {
  document.documentElement.dataset.platform = "android";
  const finish = new BookFinish(() => "moves");
  const { container } = await render(FinishedTick, { finish });
  const tick = tickIn(container);
  finish.mark(tick);
  finish.stop();
  const strokes = tick.getAnimations({ subtree: true });
  const shipped = await inkOf(checkCircle);

  const amounts: number[] = [];
  for (const share of [0, 0.2, 0.4, 0.7, 1]) {
    for (const stroke of strokes) {
      stroke.pause();
      stroke.currentTime =
        share * Number(stroke.effect?.getComputedTiming().duration) * 0.999;
    }
    const drawn = await inkOf(asDrawnNow(tick));
    expect(strayInk(drawn, shipped), `at ${String(share)}`).toBe(0);
    amounts.push(inked(drawn));
  }

  expect(strokes).toHaveLength(2);
  expect(amounts).toEqual(amounts.toSorted((one, other) => one - other));
  expect(new Set(amounts).size).toBe(amounts.length);
});
