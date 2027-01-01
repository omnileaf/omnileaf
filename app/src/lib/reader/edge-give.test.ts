import { afterEach, expect, test } from "vitest";

import { givenWayAround } from "./edge-give.ts";

function pageInPreview(): {
  readonly preview: HTMLElement;
  readonly page: HTMLElement;
} {
  document.body.innerHTML = `
    <div data-reader-preview style="position: absolute; left: 10px; top: 20px; width: 200px; height: 300px">
      <div style="position: absolute; left: 30px; top: 40px; width: 50px; height: 60px"></div>
    </div>`;
  const preview = document.querySelector<HTMLElement>("[data-reader-preview]");
  const page = preview?.querySelector("div");
  if (preview === null || page === null || page === undefined) {
    throw new Error("the page is not drawn");
  }
  return { preview, page };
}

function cornerOf(element: Element): {
  readonly x: number;
  readonly y: number;
} {
  const { left, top } = element.getBoundingClientRect();
  return { x: left, y: top };
}

afterEach(() => {
  document.body.innerHTML = "";
});

test("says where a page drawn past its limits comes to rest", () => {
  const { preview, page } = pageInPreview();
  const resting = cornerOf(page);

  preview.style.translate = "12px -30px";
  preview.style.scale = "1.25";

  const drawn = cornerOf(page);
  const given = givenWayAround(page);
  expect(drawn).not.toEqual(resting);
  expect(given.atRest(drawn).x).toBeCloseTo(resting.x, 3);
  expect(given.atRest(drawn).y).toBeCloseTo(resting.y, 3);
  expect(given.drawn(resting).x).toBeCloseTo(drawn.x, 3);
  expect(given.drawn(resting).y).toBeCloseTo(drawn.y, 3);
});

test("leaves a place alone while the page is at rest", () => {
  const { page } = pageInPreview();
  const resting = cornerOf(page);

  expect(givenWayAround(page).atRest(resting)).toEqual(resting);
  expect(givenWayAround(page).drawn(resting)).toEqual(resting);
});
