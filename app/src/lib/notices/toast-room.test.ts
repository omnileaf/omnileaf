import { afterEach, expect, test } from "vitest";

import { restingBoxOf } from "./toast-room";

const MOTION = "10s linear";

afterEach(() => {
  document.body.replaceChildren();
});

function sheetWithRow(sheetStyle: Partial<CSSStyleDeclaration>): {
  sheet: HTMLElement;
  row: HTMLElement;
} {
  const sheet = document.createElement("div");
  sheet.setAttribute("role", "dialog");
  Object.assign(sheet.style, {
    position: "fixed",
    left: "0px",
    width: "390px",
    height: "400px",
    overflow: "auto",
    border: "2px solid",
    ...sheetStyle,
  });
  const filler = document.createElement("div");
  filler.style.height = "600px";
  const row = document.createElement("div");
  row.style.height = "56px";
  sheet.append(filler, row);
  document.body.append(sheet);
  sheet.scrollTop = 120;
  return { sheet, row };
}

function moveTo(sheet: HTMLElement, rest: Partial<CSSStyleDeclaration>): void {
  sheet.getBoundingClientRect();
  sheet.style.transition = `translate ${MOTION}, transform ${MOTION}, scale ${MOTION}`;
  Object.assign(sheet.style, rest);
}

function settledBoxOf(sheet: HTMLElement, row: HTMLElement): DOMRect {
  for (const motion of sheet.getAnimations()) {
    motion.finish();
  }
  return row.getBoundingClientRect();
}

test("gives a row's own box while its sheet rests, even with a resting translate", () => {
  const { row } = sheetWithRow({ top: "50%", translate: "0 -50%" });

  expect(restingBoxOf(row).toJSON()).toEqual(
    row.getBoundingClientRect().toJSON(),
  );
});

test("gives where a row comes to rest while its sheet slides up from below", () => {
  const { sheet, row } = sheetWithRow({ top: "444px", translate: "0 100%" });
  moveTo(sheet, { translate: "none" });

  const whileSliding = restingBoxOf(row).toJSON();

  expect(sheet.getAnimations().length).toBeGreaterThan(0);
  expect(whileSliding).toEqual(settledBoxOf(sheet, row).toJSON());
});

test("keeps a sheet's resting translate while it slides to it", () => {
  const { sheet, row } = sheetWithRow({ top: "50%", translate: "0 50%" });
  moveTo(sheet, { translate: "0 -50%" });

  const whileSliding = restingBoxOf(row).toJSON();

  expect(whileSliding).toEqual(settledBoxOf(sheet, row).toJSON());
});

test("follows a dialog that drops in and grows from its top edge", () => {
  const { sheet, row } = sheetWithRow({
    top: "100px",
    transformOrigin: "50% 0",
    transform: "translateY(-22px) scaleY(0.9)",
  });
  moveTo(sheet, { transform: "none" });

  const whileDropping = restingBoxOf(row);
  const settled = settledBoxOf(sheet, row);

  expect(whileDropping.top).toBeCloseTo(settled.top, 3);
  expect(whileDropping.height).toBeCloseTo(settled.height, 3);
});

test("gives a row's own box when its sheet is not fixed, whatever moves it", () => {
  const { sheet, row } = sheetWithRow({
    position: "absolute",
    top: "444px",
    translate: "0 100%",
  });
  moveTo(sheet, { translate: "none" });

  expect(restingBoxOf(row).toJSON()).toEqual(
    row.getBoundingClientRect().toJSON(),
  );
});
