import { afterEach, beforeEach, expect, test } from "vitest";

import { dropSlidTaps } from "./slid-tap.ts";

const BODY = `
  <button id="behind">Behind</button>
  <div role="dialog" style="position: fixed; top: 100px; left: 0">
    <h2 id="heading">Filter</h2>
    <button id="first"><span id="words">First</span><span id="mark">✓</span></button>
    <button id="second">Second</button>
    <label id="label" for="box">Third</label>
    <input id="box" type="checkbox" />
  </div>
`;

const chosen: string[] = [];
let stop: () => void;

function part(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`no ${id}`);
  }
  return found;
}

function surface(): HTMLElement {
  const found = document.querySelector<HTMLElement>("[role]");
  if (found === null) {
    throw new Error("no sheet");
  }
  return found;
}

function press(id: string, pointerType = "touch"): void {
  part(id).dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      isPrimary: true,
      pointerType,
    }),
  );
}

function move(by = 40): void {
  surface().style.top = `${String(100 - by)}px`;
}

function lift(id: string, pointerType = "touch"): void {
  part(id).dispatchEvent(
    new PointerEvent("click", {
      bubbles: true,
      cancelable: true,
      detail: 1,
      pointerType,
    }),
  );
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  chosen.length = 0;
  for (const control of document.querySelectorAll("button, input")) {
    control.addEventListener("click", () => {
      chosen.push(control.id);
    });
  }
  stop = dropSlidTaps(document);
});

afterEach(() => {
  stop();
  document.body.replaceChildren();
});

test.each(["dialog", "alertdialog", "menu", "listbox"])(
  "drops a tap on a %s that moved another control under the finger",
  (role) => {
    surface().setAttribute("role", role);
    press("first");
    move();
    lift("second");

    expect(chosen).toEqual([]);
  },
);

test("drops a tap that began on words and ended on a control the sheet brought", () => {
  press("heading");
  move();
  lift("second");

  expect(chosen).toEqual([]);
});

test("drops a tap that began on the page before the sheet came over it", () => {
  const sheet = surface();
  sheet.remove();
  press("behind");
  document.body.append(sheet);
  lift("second");

  expect(chosen).toEqual([]);
});

test("drops a tap whose label belongs to another control than the one touched", () => {
  press("first");
  move();
  lift("label");

  expect(chosen).toEqual([]);
});

test("takes the next tap after a dropped one", () => {
  press("first");
  move();
  lift("second");
  press("second");
  lift("second");

  expect(chosen).toEqual(["second"]);
});

test("takes a tap that stays on one control while the sheet moves", () => {
  press("words");
  move(4);
  lift("mark");

  expect(chosen).toEqual(["first"]);
});

test.each([
  ["label", "box"],
  ["box", "label"],
])("takes a tap from a control's %s to its %s", (from, to) => {
  press(from);
  move(4);
  lift(to);

  expect(chosen).toContain("box");
});

test("leaves a tap between two controls alone while the sheet is still", () => {
  press("first");
  lift("second");

  expect(chosen).toEqual(["second"]);
});

test("leaves a mouse alone", () => {
  press("first", "mouse");
  move();
  lift("second", "mouse");

  expect(chosen).toEqual(["second"]);
});

test("takes a key's press after a touch that made no tap", () => {
  press("first");
  move();
  part("second").dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
  );
  part("second").click();

  expect(chosen).toEqual(["second"]);
});

test("takes a screen reader's tap, which has no finger, after a touch that made none", () => {
  press("first");
  move();
  part("second").click();

  expect(chosen).toEqual(["second"]);
});

test("leaves the page itself alone", () => {
  press("first");
  move();
  lift("behind");

  expect(chosen).toEqual(["behind"]);
});
