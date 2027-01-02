import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  followKeyboard,
  showWhatIsTyped,
  whenKeyboardOpens,
} from "./keyboard-inset";

class FakeViewport extends EventTarget {
  height: number;
  offsetTop = 0;
  scale = 1;

  constructor(height: number) {
    super();
    this.height = height;
  }

  pinchTo(scale: number, keyboard = 0): void {
    this.scale = scale;
    this.height = (root.clientHeight - keyboard) / scale;
    this.dispatchEvent(new Event("resize"));
  }

  moveTo(height: number, offsetTop: number): void {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event("resize"));
  }
}

const root = document.documentElement;

function sizes(): { inset: string; height: string } {
  return {
    inset: root.style.getPropertyValue("--keyboard-inset"),
    height: root.style.getPropertyValue("--keyboard-height"),
  };
}

afterEach(() => {
  root.style.removeProperty("--keyboard-inset");
  root.style.removeProperty("--keyboard-height");
});

test("names the keyboard's height, and how much of it the page's foot is still under once WebKit has scrolled the page for it", () => {
  const layoutHeight = root.clientHeight;
  const viewport = new FakeViewport(layoutHeight);
  const stop = followKeyboard(viewport, root);
  const seen = [sizes()];

  viewport.moveTo(layoutHeight - 335, 0);
  seen.push(sizes());
  viewport.moveTo(layoutHeight - 335, 200);
  seen.push(sizes());
  viewport.moveTo(layoutHeight - 335, 335);
  seen.push(sizes());
  viewport.moveTo(layoutHeight, 0);
  seen.push(sizes());
  stop();
  seen.push(sizes());

  expect(seen).toEqual([
    { inset: "0px", height: "0px" },
    { inset: "335px", height: "335px" },
    { inset: "135px", height: "335px" },
    { inset: "0px", height: "335px" },
    { inset: "0px", height: "0px" },
    { inset: "", height: "" },
  ]);
});

test.each([
  { zoom: "twice its size", scale: 2, overOne: "0px" },
  {
    zoom: "a hair over its size, where a pinch out may end",
    scale: 1.005,
    overOne: "335px",
  },
])(
  "takes no keyboard for a page pinched to $zoom, and $overOne of one that is open",
  ({ scale, overOne }) => {
    const viewport = new FakeViewport(root.clientHeight);
    const stop = followKeyboard(viewport, root);

    viewport.pinchTo(scale);
    const alone = sizes();
    viewport.pinchTo(scale, 335);
    const open = sizes();
    stop();

    expect({ alone, open }).toEqual({
      alone: { inset: "0px", height: "0px" },
      open: { inset: overOne, height: overOne },
    });
  },
);

test("keeps what rests on the keyboard over it while two fingers zoom the page and move it, until the keyboard closes", () => {
  const viewport = new FakeViewport(root.clientHeight);
  const stop = followKeyboard(viewport, root);
  viewport.moveTo(root.clientHeight - 335, 0);

  viewport.pinchTo(2, 335);
  const pinched = sizes();
  viewport.offsetTop = 200;
  viewport.dispatchEvent(new Event("scroll"));
  const moved = sizes();
  viewport.pinchTo(2);
  const closed = sizes();
  stop();

  expect({ pinched, moved, closed }).toEqual({
    pinched: { inset: "335px", height: "335px" },
    moved: { inset: "335px", height: "335px" },
    closed: { inset: "0px", height: "0px" },
  });
});

test("measures the keyboard again once a page is back at its size under it", () => {
  const viewport = new FakeViewport(root.clientHeight);
  const stop = followKeyboard(viewport, root);
  viewport.pinchTo(2);

  viewport.scale = 1;
  viewport.moveTo(root.clientHeight - 335, 0);

  expect(sizes()).toEqual({ inset: "335px", height: "335px" });
  stop();
});

test.each([
  {
    page: "a page as high as the screen, before WebKit scrolls it",
    client: 874,
    offsetTop: 0,
    expected: { inset: "335px", height: "335px" },
  },
  {
    page: "a page as high as the screen, scrolled up for the keyboard",
    client: 874,
    offsetTop: 335,
    expected: { inset: "0px", height: "335px" },
  },
  {
    page: "a page without the safe areas, scrolled up for the keyboard",
    client: 778,
    offsetTop: 239,
    expected: { inset: "0px", height: "239px" },
  },
])("measures the keyboard under $page", ({ client, offsetTop, expected }) => {
  const page = document.createElement("div");
  Object.defineProperty(page, "clientHeight", { value: client });
  const viewport = new FakeViewport(539);
  viewport.offsetTop = offsetTop;

  const stop = followKeyboard(viewport, page);

  expect({
    inset: page.style.getPropertyValue("--keyboard-inset"),
    height: page.style.getPropertyValue("--keyboard-height"),
  }).toEqual(expected);
  stop();
});

describe("the field being typed in", () => {
  let field: HTMLInputElement;
  const scrolled = vi.fn();

  beforeEach(() => {
    field = document.createElement("input");
    field.scrollIntoView = scrolled;
    document.body.append(field);
  });

  afterEach(() => {
    field.remove();
    scrolled.mockReset();
  });

  test("comes into sight as the keyboard opens and as it gets the focus over an open one", () => {
    const viewport = new FakeViewport(root.clientHeight);
    const stop = showWhatIsTyped(viewport, root);
    field.focus();
    const asked = [scrolled.mock.calls.length];

    viewport.moveTo(root.clientHeight - 335, 0);
    asked.push(scrolled.mock.calls.length);
    field.blur();
    field.focus();
    asked.push(scrolled.mock.calls.length);
    viewport.moveTo(root.clientHeight, 0);
    asked.push(scrolled.mock.calls.length);
    stop();
    viewport.moveTo(root.clientHeight - 335, 0);
    asked.push(scrolled.mock.calls.length);

    expect(asked).toEqual([0, 1, 2, 2, 2]);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
  });

  test("stays where it is on a page zoomed in by two fingers", () => {
    const viewport = new FakeViewport(root.clientHeight);
    const stop = showWhatIsTyped(viewport, root);
    field.focus();

    viewport.pinchTo(2);
    viewport.pinchTo(2, 335);
    stop();

    expect(scrolled).not.toHaveBeenCalled();
  });

  test("stays where it is when it takes no words", () => {
    field.type = "checkbox";
    const viewport = new FakeViewport(root.clientHeight - 335);
    const stop = showWhatIsTyped(viewport, root);

    field.focus();
    stop();

    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe("a field taller than the room over the keyboard", () => {
  const ROOM = 200;
  const ABOVE = 1000;
  const LINE = 20;
  let list: HTMLElement;
  let field: HTMLTextAreaElement;

  beforeEach(() => {
    list = document.createElement("div");
    list.style.cssText = `position: relative; block-size: ${String(ROOM)}px; overflow-y: auto`;
    const before = document.createElement("div");
    before.style.blockSize = `${String(ABOVE)}px`;
    field = document.createElement("textarea");
    field.style.cssText = `display: block; box-sizing: border-box; border: 0; padding: 0; block-size: 800px; line-height: ${String(LINE)}px; resize: none`;
    field.value = Array.from({ length: 40 }, () => "Line").join("\n");
    field.setSelectionRange(field.value.length, field.value.length);
    list.append(before, field);
    document.body.append(list);
  });

  afterEach(() => {
    list.remove();
  });

  test("shows the line the caret is in as the keyboard opens", () => {
    const viewport = new FakeViewport(root.clientHeight);
    const stop = showWhatIsTyped(viewport, root);
    list.scrollTop = ABOVE;
    field.focus({ preventScroll: true });

    viewport.moveTo(root.clientHeight - 335, 0);
    stop();

    expect(list.scrollTop).toBe(ABOVE + 40 * LINE - ROOM);
  });

  test("stays under the finger that taps it over an open keyboard, which has yet to place the caret", () => {
    const stop = showWhatIsTyped(
      new FakeViewport(root.clientHeight - 335),
      root,
    );
    list.scrollTop = ABOVE;

    field.focus({ preventScroll: true });
    stop();

    expect(list.scrollTop).toBe(ABOVE);
  });

  test("shows the line the caret is in when it gets the focus from out of sight", () => {
    const stop = showWhatIsTyped(
      new FakeViewport(root.clientHeight - 335),
      root,
    );

    field.focus({ preventScroll: true });
    stop();

    expect(list.scrollTop).toBe(ABOVE + 40 * LINE - ROOM);
  });
});

test("leaves the inset alone while the keyboard stays where it was", () => {
  const viewport = new FakeViewport(root.clientHeight - 336);
  const stop = followKeyboard(viewport, root);
  const write = vi.spyOn(root.style, "setProperty");

  viewport.moveTo(root.clientHeight - 336, 0);
  viewport.dispatchEvent(new Event("scroll"));
  stop();

  expect(write).not.toHaveBeenCalled();
  write.mockRestore();
});

async function attributesSettled(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

test("places once as Android reports the keyboard shown and again once the page has shortened", async () => {
  const place = vi.fn();
  const stop = whenKeyboardOpens(root, place);

  root.toggleAttribute("data-keyboard-shown", true);
  await attributesSettled();
  window.dispatchEvent(new Event("resize"));
  window.dispatchEvent(new Event("resize"));
  stop();
  root.toggleAttribute("data-keyboard-shown", false);

  expect(place).toHaveBeenCalledTimes(2);
});

/** Keeps the browser's own resizes, which may still arrive while a test runs, from the code under test. */
function ignoreRealResizes(): () => void {
  const swallow = (event: Event): void => {
    if (event.isTrusted) {
      event.stopImmediatePropagation();
    }
  };
  window.addEventListener("resize", swallow, { capture: true });
  return () => {
    window.removeEventListener("resize", swallow, { capture: true });
  };
}

test("leaves the page alone while no keyboard shows and after it closes", async () => {
  const hearRealResizes = ignoreRealResizes();
  const place = vi.fn();
  const stop = whenKeyboardOpens(root, place);

  window.dispatchEvent(new Event("resize"));
  root.toggleAttribute("data-keyboard-shown", true);
  await attributesSettled();
  root.toggleAttribute("data-keyboard-shown", false);
  await attributesSettled();
  window.dispatchEvent(new Event("resize"));
  stop();
  hearRealResizes();

  expect(place).toHaveBeenCalledTimes(1);
});
