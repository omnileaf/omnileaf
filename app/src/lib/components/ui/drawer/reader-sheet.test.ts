import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../../../app.css";

import { followTouches } from "#lib/haptics/touch-response.ts";
import type { TouchFeedback } from "#lib/ipc/bindings.ts";
import { installFakeIpc, removeFakeIpc } from "#lib/ipc/fake-ipc.ts";
import { pagesInPhoneForm, pagesInTurnedForm } from "#lib/page/breakpoints.ts";
import { restsOnKeyboard } from "#lib/page/keyboard-inset.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import DrawerHarness from "./DrawerHarness.svelte";
import { reportsReaderHeight } from "./reader-sheet-drag.svelte.ts";

const PHONE_HEIGHT = 844;
const medium = PHONE_HEIGHT * 0.54;
const high = PHONE_HEIGHT * 0.74;
const low = PHONE_HEIGHT * 0.3;
const ANDROID_TOUCH_TARGET = 48;

beforeEach(async () => {
  await page.viewport(390, PHONE_HEIGHT);
  followCorePlatform("android");
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function pointer(target: Element, type: string, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: "touch",
      clientY: y,
    }),
  );
}

function drag(target: Element, from: number, to: number): void {
  pointer(target, "pointerdown", from);
  pointer(target, "pointermove", to);
  pointer(target, "pointerup", to);
}

function playedFeedback(): TouchFeedback[] {
  const played: TouchFeedback[] = [];
  installFakeIpc(
    window,
    {
      playTouchFeedback: (feedback) => {
        played.push(feedback);
      },
      followBackHistory: () => null,
    },
    "/",
  );
  const stop = followTouches(document);
  onTestFinished(() => {
    stop();
    removeFakeIpc(window);
  });
  return played;
}

function settledAnswers(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve);
  });
}

test.each(["android", "ios"] as const)(
  "%s phone grip cycles from medium, with keyboard steps between stops",
  async (platform) => {
    followCorePlatform(platform);
    const onReaderHeight = vi.fn<(height: number) => void>();
    await render(DrawerHarness, { readerStops: true, onReaderHeight });
    const height = () => onReaderHeight.mock.lastCall?.[0];

    await expect.poll(height).toBeCloseTo(medium, 0);
    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect.poll(height).toBeCloseTo(high, 0);
    await page.getByRole("button", { name: "Collapse", exact: true }).click();
    await expect.poll(height).toBeCloseTo(low, 0);
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(height).toBeCloseTo(medium, 0);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(height).toBeCloseTo(low, 0);
    await userEvent.keyboard("{Enter}");
    await expect.poll(height).toBeCloseTo(medium, 0);
    await userEvent.keyboard(" ");
    await expect.poll(height).toBeCloseTo(high, 0);
  },
);

const KEYBOARD = 335;

class FakeViewport extends EventTarget {
  height = PHONE_HEIGHT;
  readonly offsetTop = 0;
  readonly scale = 1;

  openKeyboard(): void {
    this.height = PHONE_HEIGHT - KEYBOARD;
    this.dispatchEvent(new Event("resize"));
  }

  closeKeyboard(): void {
    this.height = PHONE_HEIGHT;
    this.dispatchEvent(new Event("resize"));
  }
}

const FRAMES_TO_SETTLE = 3;

async function framesPass(): Promise<void> {
  for (let frame = 0; frame < FRAMES_TO_SETTLE; frame++) {
    await new Promise(requestAnimationFrame);
  }
}

function keyboardUnderTheSheet(): FakeViewport {
  const viewport = new FakeViewport();
  onTestFinished(restsOnKeyboard(viewport, document.documentElement));
  return viewport;
}

/** The room a sheet gives its list in each frame until it has stopped moving. */
async function roomInEachFrame(sheet: Element): Promise<number[]> {
  const rooms: number[] = [];
  do {
    rooms.push(sheet.clientHeight);
    await new Promise(requestAnimationFrame);
  } while (sheet.getAnimations().length > 0);
  rooms.push(sheet.clientHeight);
  return rooms;
}

test.each([
  { stop: "its middle stop", presses: 0, room: Math.round(medium) },
  { stop: "its top stop", presses: 1, room: PHONE_HEIGHT - KEYBOARD },
])(
  "an iPhone's sheet at $stop never gives its list less room than it ends with as the keyboard opens",
  async ({ presses, room }) => {
    followCorePlatform("ios");
    const viewport = keyboardUnderTheSheet();
    await render(DrawerHarness, { readerStops: true });
    const sheet = page.getByRole("dialog").element();
    for (let press = 0; press < presses; press++) {
      await page.getByRole("button", { name: "Expand", exact: true }).click();
    }
    await roomInEachFrame(sheet);

    viewport.openKeyboard();
    const rooms = await roomInEachFrame(sheet);

    expect(Math.min(...rooms)).toBe(room);
    expect(sheet.clientHeight).toBe(room);
    expect(sheet.getBoundingClientRect().bottom).toBe(PHONE_HEIGHT);
  },
);

test.each([
  { stop: "its middle stop", presses: 0 },
  { stop: "its top stop", presses: 1 },
])(
  "an iPhone's sheet at $stop tells the reader nothing of a keyboard that opens and closes",
  async ({ presses }) => {
    followCorePlatform("ios");
    const viewport = keyboardUnderTheSheet();
    const onReaderHeight = vi.fn<(height: number) => void>();
    await render(DrawerHarness, { readerStops: true, onReaderHeight });
    const sheet = page.getByRole("dialog").element();
    for (let press = 0; press < presses; press++) {
      await page.getByRole("button", { name: "Expand", exact: true }).click();
    }
    await roomInEachFrame(sheet);
    await framesPass();
    onReaderHeight.mockClear();

    viewport.openKeyboard();
    await roomInEachFrame(sheet);
    await framesPass();
    viewport.closeKeyboard();
    await roomInEachFrame(sheet);
    await framesPass();

    expect(onReaderHeight).not.toHaveBeenCalled();
  },
);

test("an iPhone's sheet left at another stop over the keyboard tells the reader once the keyboard closes", async () => {
  followCorePlatform("ios");
  const viewport = keyboardUnderTheSheet();
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const sheet = page.getByRole("dialog").element();
  await roomInEachFrame(sheet);
  viewport.openKeyboard();
  await roomInEachFrame(sheet);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await roomInEachFrame(sheet);
  await framesPass();

  viewport.closeKeyboard();
  await roomInEachFrame(sheet);

  await expect
    .poll(() => Math.round(onReaderHeight.mock.lastCall?.[0] ?? 0))
    .toBe(Math.round(sheet.getBoundingClientRect().height));
});

test("an iPhone's sheet dragged over the keyboard starts from where it stands", async () => {
  followCorePlatform("ios");
  const viewport = keyboardUnderTheSheet();
  await render(DrawerHarness, { readerStops: true });
  const sheet = page.getByRole("dialog").element();
  const header = page.getByText("Mark read").element();
  vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
  viewport.openKeyboard();
  await roomInEachFrame(sheet);

  pointer(header, "pointerdown", 300);
  pointer(header, "pointermove", 340);

  await expect.poll(() => sheet.clientHeight).toBe(Math.round(medium) - 40);
  pointer(header, "pointercancel", 340);
});

test("header drag follows reversals, restores on cancel and settles or dismisses on release", async () => {
  const onReaderHeight = vi.fn<(height: number) => void>();
  const onDismiss = vi.fn();
  const { rerender } = await render(DrawerHarness, {
    readerStops: true,
    onReaderHeight,
    onDismiss,
  });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  const header = page.getByText("Mark read").element();
  vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
  await expect.poll(height).toBeCloseTo(medium, 0);

  pointer(header, "pointerdown", 500);
  pointer(header, "pointermove", 410);
  await expect.poll(height).toBeCloseTo(medium + 90, 0);
  pointer(header, "pointermove", 600);
  await expect.poll(height).toBeCloseTo(medium - 100, 0);
  pointer(header, "pointercancel", 600);
  await expect.poll(height).toBeCloseTo(medium, 0);
  expect(onDismiss).not.toHaveBeenCalled();

  pointer(header, "pointerdown", 500);
  pointer(header, "pointermove", 670);
  pointer(header, "pointerup", 670);
  await expect.poll(height).toBeCloseTo(low, 0);

  pointer(header, "pointerdown", 600);
  pointer(header, "pointermove", 700);
  pointer(header, "pointerup", 700);
  expect(onDismiss).toHaveBeenCalledOnce();
  await rerender({ open: false });
  await expect.poll(height).toBe(0);
});

test("dragging the grip consumes the generated click and keeps the next tap", async () => {
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  await expect
    .poll(() => onReaderHeight.mock.lastCall?.[0])
    .toBeCloseTo(medium, 0);
  const grip = page
    .getByRole("button", { name: "Expand", exact: true })
    .element();
  vi.spyOn(grip, "setPointerCapture").mockImplementation(() => undefined);
  pointer(grip, "pointerdown", 500);
  pointer(grip, "pointermove", 390);
  pointer(grip, "pointerup", 390);
  grip.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  await expect
    .element(page.getByRole("button", { name: "Collapse", exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Expand", exact: true }))
    .toBeVisible();
});

test("pointer gestures in the content keep the stop and a wide window resets the reported height", async () => {
  const onReaderHeight = vi.fn<(height: number) => void>();
  const onDismiss = vi.fn();
  await render(DrawerHarness, {
    readerStops: true,
    onReaderHeight,
    onDismiss,
    action: "Select",
  });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  await expect.poll(height).toBeCloseTo(medium, 0);
  const content = page.getByRole("button", { name: "Select" }).element();
  const capture = vi.spyOn(content, "setPointerCapture");
  pointer(content, "pointerdown", 480);
  pointer(content, "pointermove", 720);
  pointer(content, "pointerup", 720);
  expect(capture).not.toHaveBeenCalled();
  expect(onDismiss).not.toHaveBeenCalled();
  expect(height()).toBeCloseTo(medium, 0);

  await page.viewport(1024, PHONE_HEIGHT);
  await expect.poll(height).toBe(0);
});

test("leaves the grip ready for a new drag after resizing out of phone mode mid-drag", async () => {
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  const grip = () =>
    page.getByRole("button", { name: "Expand", exact: true }).element();
  await expect.poll(height).toBeCloseTo(medium, 0);
  vi.spyOn(grip(), "setPointerCapture").mockImplementation(() => undefined);
  pointer(grip(), "pointerdown", 500);
  pointer(grip(), "pointermove", 440);
  await expect.poll(height).toBeCloseTo(medium + 60, 0);

  await page.viewport(700, 390);
  await expect.poll(height).toBe(0);
  pointer(page.getByText("Mark read").element(), "pointerup", 440);
  await page.viewport(390, PHONE_HEIGHT);

  await expect.poll(height).toBeCloseTo(medium, 0);
  vi.spyOn(grip(), "setPointerCapture").mockImplementation(() => undefined);
  pointer(grip(), "pointerdown", 500);
  pointer(grip(), "pointermove", 390);
  pointer(grip(), "pointerup", 390);
  await expect.poll(height).toBeCloseTo(high, 0);
});

test("the lower two stops leave room for the header and content in a short window", async () => {
  const viewport = 220;
  await page.viewport(390, viewport);
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  const header = page.getByText("Mark read").element();
  const sheet = page.getByRole("dialog").element();
  const headerHeight = () =>
    header.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
  const floor = headerHeight() + ANDROID_TOUCH_TARGET;
  expect(floor).toBeGreaterThan(viewport * 0.54);

  await expect.poll(height).toBeCloseTo(floor, 0);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect.poll(height).toBeCloseTo(viewport * 0.74, 0);
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect.poll(height).toBeCloseTo(floor, 0);
  expect(headerHeight()).toBeCloseTo(floor - ANDROID_TOUCH_TARGET, 0);
});

test("a touch drag answers once at another stop and stays quiet at the same stop, on cancel and on dismiss", async () => {
  const played = playedFeedback();
  const onReaderHeight = vi.fn<(height: number) => void>();
  const onDismiss = vi.fn();
  await render(DrawerHarness, { readerStops: true, onReaderHeight, onDismiss });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  const header = page.getByText("Mark read").element();
  vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
  await expect.poll(height).toBeCloseTo(medium, 0);

  drag(header, 500, 480);
  pointer(header, "pointerdown", 500);
  pointer(header, "pointermove", 350);
  pointer(header, "pointercancel", 350);
  await expect.poll(height).toBeCloseTo(medium, 0);
  expect(played).toEqual([]);

  drag(header, 500, 670);
  await expect.poll(height).toBeCloseTo(low, 0);
  expect(played).toEqual(["selection"]);

  drag(header, 600, 700);
  expect(onDismiss).toHaveBeenCalledOnce();
  await settledAnswers();
  expect(played).toEqual(["selection"]);
});

test("a release after the sheet starts closing keeps the dragged height and stays quiet", async () => {
  const played = playedFeedback();
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const header = page.getByText("Mark read").element();
  const dialog = page.getByRole("dialog").element();
  vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
  await expect
    .poll(() => onReaderHeight.mock.lastCall?.[0])
    .toBeCloseTo(medium, 0);

  pointer(header, "pointerdown", 500);
  pointer(header, "pointermove", 350);
  await expect
    .poll(() => onReaderHeight.mock.lastCall?.[0])
    .toBeCloseTo(medium + 150, 0);
  const dragged = dialog.getAttribute("style");
  dialog.setAttribute("data-state", "closed");
  pointer(header, "pointerup", 350);
  await settledAnswers();

  expect(dialog.getAttribute("style")).toBe(dragged);
  expect(played).toEqual([]);
});

test.each([
  { width: 844, height: 390 },
  { width: 568, height: 320 },
])(
  "an iPhone turned on its side to $width by $height mid-drag ends the drag and opens the sheet nearly to the top",
  async ({ width, height: turnedHeight }) => {
    const reader = Symbol("reader");
    pagesInPhoneForm.add(reader);
    onTestFinished(() => {
      pagesInPhoneForm.delete(reader);
    });
    followCorePlatform("ios");
    const onReaderHeight = vi.fn<(height: number) => void>();
    await render(DrawerHarness, { readerStops: true, onReaderHeight });
    const height = () => onReaderHeight.mock.lastCall?.[0];
    const grip = page
      .getByRole("button", { name: "Expand", exact: true })
      .element();
    await expect.poll(height).toBeCloseTo(medium, 0);
    vi.spyOn(grip, "setPointerCapture").mockImplementation(() => undefined);
    pointer(grip, "pointerdown", 500);
    pointer(grip, "pointermove", 440);
    await expect.poll(height).toBeCloseTo(medium + 60, 0);

    await page.viewport(width, turnedHeight);
    await expect.poll(height).toBeCloseTo(turnedHeight * 0.86, 0);

    await page.viewport(390, PHONE_HEIGHT);
    await expect.poll(height).toBeCloseTo(medium, 0);
  },
);

test("an Android phone turned on its side keeps some of the page over the sheet until it is pulled up", async () => {
  const reader = Symbol("reader");
  pagesInTurnedForm.add(reader);
  onTestFinished(() => {
    pagesInTurnedForm.delete(reader);
  });
  const width = 844;
  const turnedHeight = 390;
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  await expect.poll(height).toBeCloseTo(medium, 0);

  await page.viewport(width, turnedHeight);
  await expect.poll(height).toBeCloseTo(turnedHeight * 0.54, 0);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect.poll(height).toBeCloseTo(turnedHeight * 0.86, 0);
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect.poll(height).toBeCloseTo(turnedHeight * 0.54, 0);
});

test("reports where the sheet rests when its place still read as on the way in the frame its move ended", async () => {
  const sheet = document.createElement("div");
  document.body.append(sheet);
  let top = PHONE_HEIGHT - medium + 7;
  vi.spyOn(sheet, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, top, 390, medium),
  );
  const report = vi.fn<(height: number) => void>();
  onTestFinished(reportsReaderHeight(sheet, report));
  await expect.poll(() => report.mock.lastCall?.[0]).toBeCloseTo(medium - 7, 0);

  top = PHONE_HEIGHT - medium;
  sheet.dispatchEvent(new TransitionEvent("transitionend"));

  await expect.poll(() => report.mock.lastCall?.[0]).toBeCloseTo(medium, 0);
});

const IPAD = { width: 834, height: 1194 };
const IPAD_SHEET_WIDTH = 640;

test("stands an iPad's reader sheet in the middle of the bottom edge with half the page above it", async () => {
  followCorePlatform("ios");
  await page.viewport(IPAD.width, IPAD.height);
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const height = () => onReaderHeight.mock.lastCall?.[0];

  await expect.poll(height).toBeCloseTo(IPAD.height * 0.55, 0);
  const box = page
    .getByRole("dialog", { name: "Volume 3" })
    .element()
    .getBoundingClientRect();
  expect(box.width).toBe(IPAD_SHEET_WIDTH);
  expect(box.left + box.width / 2).toBeCloseTo(IPAD.width / 2, 0);
  expect(box.bottom).toBeCloseTo(IPAD.height, 0);
});

test("pulls an iPad's reader sheet up to nearly the full height", async () => {
  followCorePlatform("ios");
  await page.viewport(IPAD.width, IPAD.height);
  const onReaderHeight = vi.fn<(height: number) => void>();
  await render(DrawerHarness, { readerStops: true, onReaderHeight });
  const height = () => onReaderHeight.mock.lastCall?.[0];
  const header = page.getByText("Mark read").element();
  vi.spyOn(header, "setPointerCapture").mockImplementation(() => undefined);
  await expect.poll(height).toBeCloseTo(IPAD.height * 0.55, 0);

  drag(header, 600, 100);

  await expect.poll(height).toBeCloseTo(IPAD.height * 0.92, 0);
});

test("dims nothing behind an iPad's reader sheet, so the page being set stays clear", async () => {
  followCorePlatform("ios");
  await page.viewport(IPAD.width, IPAD.height);
  await render(DrawerHarness, { readerStops: true, backdrop: "clear" });
  const scrim = document.querySelector("[data-dialog-overlay]");

  expect(scrim).not.toBeNull();
  expect(getComputedStyle(scrim ?? document.body).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
});
