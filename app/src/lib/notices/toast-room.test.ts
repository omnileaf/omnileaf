import { afterEach, expect, test, vi } from "vitest";

import { barOnScreen } from "../../../tests/components/bar-on-screen";

import {
  DOCKED_BAR_TOAST_ROOM,
  keepsToastsAbovePageCard,
  keepsToastsBelowBar,
  keepsToastsBelowTopBar,
  makesToastRoom,
  marksActionRow,
  NAVIGATION_TOAST_ROOM,
  PAGE_CARD_TOAST_ROOM,
  restingBoxOf,
  readsToastRooms,
  SHEET_BAR_TOAST_ROOM,
  SHEET_FOOT_TOAST_ROOM,
  TOP_BAR_TOAST_ROOM,
} from "./toast-room";

const MOTION = "10s linear";

let stopMakingRoom: (() => void) | undefined;
let stopReading: (() => void) | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  stopMakingRoom?.();
  stopMakingRoom = undefined;
  stopReading?.();
  stopReading = undefined;
  document.body.replaceChildren();
  document.body.style.removeProperty("margin");
  window.scrollTo(0, 0);
});

type Style = Readonly<Record<string, string>>;

function styled(element: HTMLElement, style: Style): void {
  for (const [property, value] of Object.entries(style)) {
    element.style.setProperty(property, value);
  }
}

function placeOf(box: DOMRect): readonly number[] {
  return [box.x, box.y, box.width, box.height];
}

function sheetWithRow(sheetStyle: Style): {
  sheet: HTMLElement;
  row: HTMLElement;
} {
  const sheet = document.createElement("div");
  sheet.setAttribute("role", "dialog");
  styled(sheet, {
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

function moveTo(sheet: HTMLElement, rest: Style): void {
  sheet.getBoundingClientRect();
  sheet.style.transition = `translate ${MOTION}, transform ${MOTION}, scale ${MOTION}`;
  styled(sheet, rest);
}

function settledBoxOf(sheet: HTMLElement, row: HTMLElement): DOMRect {
  for (const motion of sheet.getAnimations()) {
    motion.finish();
  }
  return row.getBoundingClientRect();
}

test("gives a row's own box while its sheet rests, even with a resting translate", () => {
  const { row } = sheetWithRow({ top: "50%", translate: "0 -50%" });

  expect(placeOf(restingBoxOf(row))).toEqual(
    placeOf(row.getBoundingClientRect()),
  );
});

test("gives where a row comes to rest while its sheet slides up from below", () => {
  const { sheet, row } = sheetWithRow({ top: "444px", translate: "0 100%" });
  moveTo(sheet, { translate: "none" });

  const whileSliding = placeOf(restingBoxOf(row));

  expect(sheet.getAnimations().length).toBeGreaterThan(0);
  expect(whileSliding).toEqual(placeOf(settledBoxOf(sheet, row)));
});

test("keeps a sheet's resting translate while it slides to it", () => {
  const { sheet, row } = sheetWithRow({ top: "50%", translate: "0 50%" });
  moveTo(sheet, { translate: "0 -50%" });

  const whileSliding = placeOf(restingBoxOf(row));

  expect(whileSliding).toEqual(placeOf(settledBoxOf(sheet, row)));
});

test("follows a dialog that drops in and grows from its top edge", () => {
  const { sheet, row } = sheetWithRow({
    top: "100px",
    "transform-origin": "50% 0",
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

  expect(placeOf(restingBoxOf(row))).toEqual(
    placeOf(row.getBoundingClientRect()),
  );
});

const ROOM = "--sample-toast-room";
const BAR_HEIGHT = 150;

function barUnderContent(contentHeight: number): {
  content: HTMLElement;
  bar: HTMLElement;
  notices: HTMLElement;
} {
  const content = document.createElement("div");
  content.style.height = `${String(contentHeight)}px`;
  const bar = document.createElement("footer");
  bar.style.height = `${String(BAR_HEIGHT)}px`;
  document.body.style.margin = "0";
  const notices = document.createElement("div");
  notices.dataset.notices = "";
  document.body.append(content, bar, notices);
  stopReading = readsToastRooms(notices) ?? undefined;
  stopMakingRoom = makesToastRoom(ROOM)(bar) ?? undefined;
  return { content, bar, notices };
}

function roomKept(): number {
  const notices = document.querySelector<HTMLElement>("[data-notices]");
  return Number.parseFloat(notices?.style.getPropertyValue(ROOM) ?? "");
}

async function framesPassed(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise(requestAnimationFrame);
  }
}

test("keeps no room for a bar that is still below the screen", () => {
  barUnderContent(window.innerHeight * 2);

  expect(roomKept()).toBe(0);
});

test("follows a bar scrolled partly into view, in the frame it is scrolled", async () => {
  const { bar } = barUnderContent(window.innerHeight * 2);
  await framesPassed(3);

  for (const shown of [40, 120, 90]) {
    window.scrollTo(0, window.innerHeight + shown);
    await framesPassed(1);

    expect(window.innerHeight - bar.getBoundingClientRect().top).toBe(shown);
    expect(roomKept()).toBe(shown);
  }
});

test("follows a bar partly below the screen when what is above it shrinks", async () => {
  const { content } = barUnderContent(window.innerHeight - 40);
  await framesPassed(3);
  expect(roomKept()).toBe(40);

  content.style.height = `${String(window.innerHeight - 120)}px`;

  await expect.poll(roomKept).toBe(120);
});

test("neither measures nor writes when a list that does not hold the bar scrolls", async () => {
  const { content, bar, notices } = barUnderContent(
    window.innerHeight - BAR_HEIGHT,
  );
  const list = document.createElement("div");
  Object.assign(list.style, { height: "200px", overflow: "auto" });
  const rows = document.createElement("div");
  rows.style.height = "2000px";
  list.append(rows);
  content.append(list);
  await framesPassed(3);
  const measured = vi.spyOn(bar, "getBoundingClientRect");
  const written = vi.spyOn(notices.style, "setProperty");
  const scrolled = vi.fn();
  list.addEventListener("scroll", scrolled);

  list.scrollTop = 300;
  await framesPassed(3);

  expect(scrolled).toHaveBeenCalled();
  expect(measured).not.toHaveBeenCalled();
  expect(written).not.toHaveBeenCalled();
});

test("writes nothing when the room it measures has not changed", async () => {
  const { bar, notices } = barUnderContent(window.innerHeight - BAR_HEIGHT);
  await framesPassed(3);
  const measured = vi.spyOn(bar, "getBoundingClientRect");
  const written = vi.spyOn(notices.style, "setProperty");

  window.dispatchEvent(new Event("resize"));

  expect(measured).toHaveBeenCalled();
  expect(written).not.toHaveBeenCalled();
});

const ROOM_TAKERS = [
  {
    what: "a bar docked at the foot",
    property: DOCKED_BAR_TOAST_ROOM,
    edge: "foot",
    tells: makesToastRoom(DOCKED_BAR_TOAST_ROOM),
  },
  {
    what: "the navigation bar",
    property: NAVIGATION_TOAST_ROOM,
    edge: "foot",
    tells: makesToastRoom(NAVIGATION_TOAST_ROOM),
  },
  {
    what: "the reader's bar",
    property: ROOM,
    edge: "foot",
    tells: makesToastRoom(ROOM),
  },
  {
    what: "the top bar",
    property: TOP_BAR_TOAST_ROOM,
    edge: "top",
    tells: keepsToastsBelowTopBar,
  },
  {
    what: "a sheet's own bar",
    property: SHEET_BAR_TOAST_ROOM,
    edge: "top",
    tells: keepsToastsBelowBar,
  },
  {
    what: "a sheet's buttons",
    property: SHEET_FOOT_TOAST_ROOM,
    edge: "foot",
    tells: marksActionRow,
  },
  {
    what: "a card in the page",
    property: PAGE_CARD_TOAST_ROOM,
    edge: "foot",
    tells: keepsToastsAbovePageCard,
  },
] as const;

test.each(ROOM_TAKERS)(
  "tells those who ask the room $what takes as it comes and goes, and never writes on the page's own style",
  ({ property, edge, tells }) => {
    const before = document.createElement("div");
    const after = document.createElement("div");
    document.body.append(before, after);
    const stopBefore = readsToastRooms(before);
    const written = vi.spyOn(document.documentElement.style, "setProperty");
    const roomsTold = () =>
      [before, after].map((element) =>
        getComputedStyle(element).getPropertyValue(property),
      );

    const takeAway = barOnScreen(edge, 64, tells);
    const stopAfter = readsToastRooms(after);
    const whileThere = roomsTold();
    takeAway();
    const onceGone = roomsTold();
    stopBefore?.();
    stopAfter?.();

    expect(whileThere).toEqual(["64px", "64px"]);
    expect(onceGone).toEqual(["", ""]);
    expect(written).not.toHaveBeenCalled();
  },
);
