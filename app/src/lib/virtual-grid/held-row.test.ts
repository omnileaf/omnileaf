import { afterEach, expect, it, vi } from "vitest";

import { viewOver } from "./held-row.ts";

const WIDTH = 400;
const WINDOW_BOTTOM = 600;

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left?: number;
}

function layOut(boxes: Readonly<Record<string, Box>>): void {
  for (const [id, { top, bottom, left = 0 }] of Object.entries(boxes)) {
    vi.spyOn(found(id), "getBoundingClientRect").mockReturnValue(
      new DOMRect(left, top, WIDTH - left, bottom - top),
    );
  }
}

function found(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`nothing is called ${id}`);
  }
  return element;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it.each([
  {
    where: "beside each other",
    markup:
      '<div id="toolbar" style="position: sticky"></div><div id="head" style="position: sticky"></div><ul id="list"></ul>',
  },
  {
    where: "with the lower one in a wrapper around the list",
    markup:
      '<div id="toolbar" style="position: sticky"></div><div><div><div id="head" style="position: sticky"></div><ul id="list"></ul></div></div>',
  },
])("sees a list below two bars, $where", ({ markup }) => {
  document.body.innerHTML = `<main id="screen">${markup}</main>`;
  layOut({
    screen: { top: 0, bottom: WINDOW_BOTTOM },
    toolbar: { top: 0, bottom: 56 },
    head: { top: 56, bottom: 93 },
    list: { top: -900, bottom: 2000 },
  });

  expect(viewOver(found("list"), found("screen")).top).toBe(93);
});

it("sees a list whole beside a panel pinned next to it", () => {
  document.body.innerHTML =
    '<main id="screen"><div><ul id="list"></ul></div><aside id="panel" style="position: sticky"></aside></main>';
  layOut({
    screen: { top: 0, bottom: WINDOW_BOTTOM },
    panel: { top: 0, bottom: WINDOW_BOTTOM, left: 300 },
    list: { top: -900, bottom: 2000 },
  });

  expect(viewOver(found("list"), found("screen")).top).toBe(0);
});
