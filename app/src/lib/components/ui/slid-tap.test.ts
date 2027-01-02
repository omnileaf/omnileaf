import { afterEach, beforeEach, expect, test } from "vitest";

import { dropSlidTaps, TAP_COMES_WITHIN_MS } from "./slid-tap.ts";

const BODY = `
  <button id="behind">Behind</button>
  <div role="dialog" style="position: fixed; top: 100px; left: 0">
    <h2 id="heading">Filter</h2>
    <button id="first"><span id="words">First</span><span id="mark">✓</span></button>
    <button id="second" style="display: block; height: 48px">Second</button>
    <label id="label" for="box">Third</label>
    <input id="box" type="checkbox" />
    <input id="field" />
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

function end(how: "pointerup" | "pointercancel", pointerId: number): void {
  document.body.dispatchEvent(
    new PointerEvent(how, {
      bubbles: true,
      isPrimary: true,
      pointerId,
      pointerType: "touch",
    }),
  );
}

function letGo(pointerId = 1): void {
  end("pointerup", pointerId);
}

/** Comes down in the middle of a part unless told another place. */
function press(id: string, pointerType = "touch", at = middleOf(id)): void {
  part(id).dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      clientX: at.x,
      clientY: at.y,
      isPrimary: true,
      pointerId: 1,
      pointerType,
    }),
  );
}

function pressWithAnotherFinger(id: string): void {
  part(id).dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      isPrimary: false,
      pointerId: 2,
      pointerType: "touch",
    }),
  );
}

function middleOf(id: string): { readonly x: number; readonly y: number } {
  const { x, y, width, height } = part(id).getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
}

function move(by = 40): void {
  surface().style.top = `${String(100 - by)}px`;
}

/** WebKit says a finger's click came from a mouse, and only its press from a finger. */
function lift(id: string, pointerType = "touch"): void {
  letGo();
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

test("drops a finger's tap that WebKit puts down to a mouse", () => {
  press("first");
  move();
  lift("second", "mouse");

  expect(chosen).toEqual([]);
});

test("takes a tap on a control drawn again under the finger while the sheet moves", () => {
  press("first");
  const again = part("first").cloneNode(true);
  again.addEventListener("click", () => {
    chosen.push("drawn again");
  });
  part("first").replaceWith(again);
  move(4);
  lift("first");

  expect(chosen).toEqual(["drawn again"]);
});

test("forgets a touch that made no tap, so a later one without a press of its own counts", async () => {
  press("first");
  letGo();
  move();
  await new Promise((resolve) => setTimeout(resolve, TAP_COMES_WITHIN_MS + 50));
  part("second").dispatchEvent(
    new PointerEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
  );

  expect(chosen).toEqual(["second"]);
});

test("starts no wait for a tap on the lift of another pointer", async () => {
  press("first");
  letGo();
  move();
  await new Promise((resolve) => setTimeout(resolve, TAP_COMES_WITHIN_MS + 50));
  letGo(2);
  part("second").dispatchEvent(
    new PointerEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
  );

  expect(chosen).toEqual(["second"]);
});

test("lets a sheet that waits for the tap hear it, already refused", () => {
  const heard: boolean[] = [];
  const hear = (event: Event): void => {
    heard.push(event.defaultPrevented);
  };
  press("behind");
  document.addEventListener("click", hear, { capture: true, once: true });
  move();
  lift("second");
  part("second").click();

  expect(heard).toEqual([true]);
  expect(chosen).toEqual(["second"]);
});

test("still drops a tap after code pressed something as the finger lifted", () => {
  press("first");
  move();
  part("behind").click();
  lift("second");

  expect(chosen).toEqual(["behind"]);
});

test("forgets a touch that the browser took for a scroll", () => {
  press("first");
  end("pointercancel", 1);
  move();
  lift("second");

  expect(chosen).toEqual(["second"]);
});

test("still drops a finger's tap after another finger landed beside it", () => {
  press("first");
  pressWithAnotherFinger("second");
  move();
  lift("second");

  expect(chosen).toEqual([]);
});

test("drops a tap however long the finger rested", async () => {
  press("first");
  await new Promise((resolve) => setTimeout(resolve, TAP_COMES_WITHIN_MS + 50));
  move();
  lift("second");

  expect(chosen).toEqual([]);
});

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

test.each([
  ["second", "second"],
  ["label", "box"],
])(
  "takes a tap on a %s that stood where the finger came down, though something over it took the press",
  (id, control) => {
    press("heading", "touch", middleOf(id));
    move(4);
    lift(id);

    expect(chosen).toContain(control);
  },
);

test("takes a tap that began at the top of a control and ended near its foot", () => {
  const { x, top, height } = part("second").getBoundingClientRect();
  press("heading", "touch", { x: x + 5, y: top + 4 });
  move(height - 8);
  lift("second");

  expect(chosen).toEqual(["second"]);
});

test("drops a tap that began just over the control the sheet brought", () => {
  const { x, top } = part("second").getBoundingClientRect();
  press("heading", "touch", { x: x + 5, y: top - 20 });
  move();
  lift("second");

  expect(chosen).toEqual([]);
});

test("takes a tap that began on no control before its sheet was there", () => {
  const sheet = surface();
  const at = middleOf("second");
  sheet.remove();
  document.body.insertAdjacentHTML("beforeend", "<p id='words-behind'>A</p>");
  press("words-behind", "touch", at);
  document.body.append(sheet);
  lift("second");

  expect(chosen).toEqual(["second"]);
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

test.each(["mouse", "pen"])("leaves a %s alone", (pointerType) => {
  press("first", pointerType);
  move();
  lift("second", pointerType);

  expect(chosen).toEqual(["second"]);
});

test.each(["mouse", "pen"])(
  "takes a click of a %s right after a finger that made no tap",
  (pointerType) => {
    press("first");
    letGo();
    move();
    press("second", pointerType);
    lift("second", pointerType);

    expect(chosen).toEqual(["second"]);
  },
);

test("takes a key's press after a touch that made no tap", () => {
  press("first");
  letGo();
  move();
  part("second").dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
  );
  part("second").click();

  expect(chosen).toEqual(["second"]);
});

test("takes a screen reader's tap, which has no finger, after a touch that made none", () => {
  press("first");
  letGo();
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

test.each([
  { began: "first", movedBy: 40, isRefused: true },
  { began: "field", movedBy: 40, isRefused: false },
  { began: "first", movedBy: 0, isRefused: false },
])(
  "refuses a field its focus: $isRefused, for a tap begun on $began and a sheet moved by $movedBy",
  ({ began, movedBy, isRefused }) => {
    press(began);
    move(movedBy);
    letGo();
    const made = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      detail: 1,
    });
    part("field").dispatchEvent(made);

    expect(made.defaultPrevented).toBe(isRefused);
  },
);
