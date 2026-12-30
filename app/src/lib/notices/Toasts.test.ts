import { BookOpen, CircleCheck, TriangleAlert } from "@lucide/svelte";
import { flushSync } from "svelte";
import { toast } from "svelte-sonner";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import { compositedContrast } from "../../../tests/components/contrast-ratio";
import "../../app.css";

import {
  type Notice,
  type NoticeAction,
  NOTICE_WINDOW_MS,
  Notices,
  UNDO_WINDOW_MS,
} from "./notices";
import SelfDismissingToastHarness from "./SelfDismissingToastHarness.svelte";
import Toasts from "./Toasts.svelte";
import { NEW_UNDO_RULES } from "./undo-setting.svelte";

const MIN_TEXT_CONTRAST = 4.5;

const READY: Notice = {
  tone: "plain",
  icon: CircleCheck,
  title: "Sample Library is ready",
  body: "Every comic in it can be read now.",
};

const UNAVAILABLE: Notice = {
  tone: "warning",
  icon: TriangleAlert,
  title: "Sample Library isn't available",
  body: "Your progress is safe.",
};

const BACK_ON_PAGE: Notice = {
  tone: "plain",
  icon: BookOpen,
  title: "Back on page 12",
};

const PAGE_12: Notice = {
  tone: "plain",
  icon: BookOpen,
  title: "Page 12",
};

const LONG_TITLE = "Back on page 12 of 48";

const WIDE_FALLBACK_FONT = '"DejaVu Sans", "Verdana", serif';

const IOS_SHEET_CORNER = 14;

const PHONE = { width: 390, height: 844 };
const NARROW_PHONE = { width: 360, height: 800 };
const TABLET = { width: 820, height: 1180 };

const START_OVER: NoticeAction = {
  label: "Start over",
  run: () => undefined,
};

const placed: HTMLElement[] = [];

const lastMouse = { x: 0, y: 0 };

window.addEventListener("pointermove", ({ clientX, clientY }) => {
  Object.assign(lastMouse, { x: clientX, y: clientY });
});

afterEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  for (const element of placed.splice(0)) {
    element.remove();
  }
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--platform-font");
  document.documentElement.style.removeProperty("--text-scale");
  await clearToasts();
});

function placeOnPage<Tag extends "button" | "main">(
  tag: Tag,
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  document.body.append(element);
  placed.push(element);
  return element;
}

function placePageHeading(): HTMLHeadingElement {
  const heading = document.createElement("h1");
  heading.tabIndex = -1;
  placeOnPage("main").append(heading);
  return heading;
}

function titled(title: string): Notice {
  return { ...READY, title };
}

function toastSaying(text: string) {
  return page.getByRole("listitem").filter({ hasText: text });
}

async function renderToasts(platform: Platform = "linux") {
  const notices = new Notices();
  await render(Toasts, { notices, platform, theme: "light" });
  return notices;
}

async function renderToastsOn(platform: Platform) {
  document.documentElement.dataset.platform = platform;
  return renderToasts(platform);
}

const FINGER = { pointerType: "touch", pointerId: 7, bubbles: true };

function putFingerOn(target: Element): void {
  vi.spyOn(target, "setPointerCapture").mockImplementation(() => undefined);
  target.dispatchEvent(new PointerEvent("pointerdown", FINGER));
}

function liftFingerFrom(target: Element): void {
  target.dispatchEvent(new PointerEvent("pointerup", FINGER));
}

function touch(target: Element): void {
  putFingerOn(target);
  liftFingerFrom(target);
}

/** Says what a browser says of a mouse that has not moved once something slides in under it. */
function reportMouseAtRestOver(toast: Locator): void {
  const place = {
    pointerType: "mouse",
    bubbles: true,
    clientX: lastMouse.x,
    clientY: lastMouse.y,
  };
  const target = cardOf(toast);
  for (
    let entered: Element | null = target;
    entered !== null;
    entered = entered.parentElement
  ) {
    entered.dispatchEvent(
      new PointerEvent("pointerenter", { ...place, bubbles: false }),
    );
  }
  target.dispatchEvent(new PointerEvent("pointermove", place));
  flushSync();
}

function middleOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.top + box.height / 2;
}

function tokenColour(token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function colourOf(token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

function cardOf(toast: Locator): Element {
  const card = toast.element().querySelector(":scope > div");
  if (card === null) {
    throw new Error("the toast has no card");
  }
  return card;
}

function iconOf(toast: Locator): Element {
  const icon = toast.element().querySelector("svg, [data-icon]");
  if (icon === null) {
    throw new Error("the toast has no icon");
  }
  return icon;
}

test("shows a notice in the notifications region", async () => {
  const notices = await renderToasts();

  notices.show(READY);

  await expect
    .element(page.getByRole("region", { name: "Notifications F6" }))
    .toHaveTextContent(
      "Sample Library is ready Every comic in it can be read now.",
    );
});

test("announces a warning at once and a plain notice politely", async () => {
  const notices = await renderToasts();

  notices.show(UNAVAILABLE);
  notices.show(READY);

  await expect
    .element(toastSaying(UNAVAILABLE.title))
    .toHaveAttribute("aria-live", "assertive");
  await expect
    .element(toastSaying(READY.title))
    .toHaveAttribute("aria-live", "polite");
});

test("stacks up to three toasts with the newest in front", async () => {
  const notices = await renderToasts();

  for (const title of ["First", "Second", "Third", "Fourth"]) {
    notices.show(titled(title));
  }

  await expect
    .element(toastSaying("Fourth"))
    .toHaveAttribute("data-front", "true");
  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-visible", "false");
  expect(
    page
      .getByRole("listitem")
      .elements()
      .map((toast) => toast.dataset.index),
  ).toEqual(["0", "1", "2", "3"]);
  expect(
    page
      .getByRole("listitem")
      .elements()
      .map((toast) => toast.textContent.trim().split(" ")[0]),
  ).toEqual(["Fourth", "Third", "Second", "First"]);
});

test("puts a toast away when it's dismissed", async () => {
  const notices = await renderToasts();
  notices.show(UNAVAILABLE);

  await page.getByRole("button", { name: "Dismiss" }).click();

  await expect.element(toastSaying(UNAVAILABLE.title)).not.toBeInTheDocument();
});

test("puts a toast away when its content dismisses it as it renders", async () => {
  const notices = await renderToasts();
  notices.present(
    SelfDismissingToastHarness,
    (handle) => ({ toast: handle }),
    "polite",
  );

  flushSync();

  expect(toast.getActiveToasts()).toEqual([]);
});

test("runs a notice's action and puts the toast away", async () => {
  const notices = await renderToasts();
  let timesRun = 0;
  notices.show({
    ...UNAVAILABLE,
    action: {
      label: "Find the folder",
      run: () => {
        timesRun += 1;
      },
    },
  });

  await page.getByRole("button", { name: "Find the folder" }).click();

  expect(timesRun).toBe(1);
  await expect.element(toastSaying(UNAVAILABLE.title)).not.toBeInTheDocument();
});

test("puts a warning's action on its own row under its words", async () => {
  const notices = await renderToasts();
  notices.show({
    ...UNAVAILABLE,
    action: { label: "Free up space", run: () => undefined },
  });

  const action = page.getByRole("button", { name: "Free up space" });
  await expect.element(action).toBeVisible();

  const words = toastSaying(UNAVAILABLE.title).getByText(
    "Your progress is safe.",
  );
  expect(action.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    words.element().getBoundingClientRect().bottom,
  );
});

test("keeps a plain notice's action beside its words", async () => {
  const notices = await renderToasts();
  notices.show({
    ...READY,
    action: { label: "Turn off", run: () => undefined },
  });

  const action = page.getByRole("button", { name: "Turn off" });
  await expect.element(action).toBeVisible();

  const words = toastSaying(READY.title).getByText(
    "Every comic in it can be read now.",
  );
  expect(action.element().getBoundingClientRect().top).toBeLessThan(
    words.element().getBoundingClientRect().bottom,
  );
});

const LARGEST_TEXT = "2";
const SMALL_PHONE = { width: 320, height: 568 };

test.each<Platform>(["ios", "linux", "macos"])(
  "puts a plain notice's action under words it would squeeze on %s",
  async (platform) => {
    await page.viewport(SMALL_PHONE.width, SMALL_PHONE.height);
    document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
    const notices = await renderToastsOn(platform);
    notices.show({
      ...BACK_ON_PAGE,
      title: LONG_TITLE,
      action: { label: "Start over", run: () => undefined },
    });

    const action = page.getByRole("button", { name: "Start over" });
    await expect.element(action).toBeVisible();

    const words = toastSaying(LONG_TITLE).getByText(LONG_TITLE);
    expect(action.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      words.element().getBoundingClientRect().bottom,
    );
  },
);

test("keeps an Android phone snackbar's action beside its words at the largest text", async () => {
  await page.viewport(SMALL_PHONE.width, SMALL_PHONE.height);
  document.documentElement.style.setProperty("--text-scale", LARGEST_TEXT);
  const notices = await renderToastsOn("android");
  notices.show({
    ...BACK_ON_PAGE,
    title: LONG_TITLE,
    action: { label: "Start over", run: () => undefined },
  });

  const action = page.getByRole("button", { name: "Start over" });
  await expect.element(action).toBeVisible();

  const words = toastSaying(LONG_TITLE).getByText(LONG_TITLE);
  expect(action.element().getBoundingClientRect().top).toBeLessThan(
    words.element().getBoundingClientRect().bottom,
  );
});

test("returns focus to where it came from once dismissed", async () => {
  const origin = placeOnPage("button");
  const notices = await renderToasts();
  notices.show(UNAVAILABLE);
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  await expect.element(dismiss).toBeVisible();
  origin.focus();
  dismiss.element().focus();

  await userEvent.keyboard("{Enter}");

  expect(document.activeElement).toBe(origin);
});

test("returns focus to the page heading once an action runs, if where it came from has gone", async () => {
  const heading = placePageHeading();
  const origin = placeOnPage("button");
  const notices = await renderToasts();
  notices.show({
    ...UNAVAILABLE,
    action: { label: "Find the folder", run: () => undefined },
  });
  const action = page.getByRole("button", { name: "Find the folder" });
  await expect.element(action).toBeVisible();
  origin.focus();
  action.element().focus();
  origin.remove();

  await userEvent.keyboard("{Enter}");

  expect(document.activeElement).toBe(heading);
});

interface ScrolledAway {
  readonly scroller: HTMLElement;
  readonly origin: HTMLButtonElement;
}

function placeOriginScrolledAway(): ScrolledAway {
  const scroller = placeOnPage("main");
  scroller.style.cssText = "position: fixed; inset: 0; overflow-y: auto";
  const origin = document.createElement("button");
  const filler = document.createElement("div");
  filler.style.blockSize = "3000px";
  scroller.append(origin, filler);
  return { scroller, origin };
}

const SCROLLED_PX = 900;

for (const { closing, platform, close, place } of [
  {
    closing: "a pressed close leaves an Android phone's page where it is",
    platform: "android",
    close: (dismiss: Locator) => dismiss.click(),
    place: SCROLLED_PX,
  },
  {
    closing: "a close made with a key scrolls an Android phone's page",
    platform: "android",
    close: () => userEvent.keyboard("{Enter}"),
    place: 0,
  },
  {
    closing: "a pressed close scrolls the page off Android phones",
    platform: "linux",
    close: (dismiss: Locator) => dismiss.click(),
    place: 0,
  },
] as const) {
  test(`${closing} as focus goes back to where it came from`, async () => {
    const { scroller, origin } = placeOriginScrolledAway();
    const notices = await renderToastsOn(platform);
    notices.show(UNAVAILABLE);
    const dismiss = page.getByRole("button", { name: "Dismiss" });
    await expect.element(dismiss).toBeVisible();
    origin.focus();
    dismiss.element().focus();
    scroller.scrollTop = SCROLLED_PX;

    await close(dismiss);

    expect(document.activeElement).toBe(origin);
    expect(scroller.scrollTop).toBe(place);
  });
}

test("withdraws a notice still on screen and keeps the others", async () => {
  const notices = await renderToasts();
  notices.show(UNAVAILABLE);
  notices.show(READY);

  notices.withdraw(UNAVAILABLE);

  await expect.element(toastSaying(UNAVAILABLE.title)).not.toBeInTheDocument();
  await expect.element(toastSaying(READY.title)).toBeVisible();
});

test("lets a plain notice lapse after a few seconds", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(READY);
  await expect.element(toastSaying(READY.title)).toBeVisible();

  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  await expect
    .element(toastSaying(READY.title))
    .toHaveAttribute("data-removed", "true");
});

test("keeps a warning until it's dismissed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(UNAVAILABLE);
  await expect.element(toastSaying(UNAVAILABLE.title)).toBeVisible();

  vi.advanceTimersByTime(NOTICE_WINDOW_MS * 10);

  await expect
    .element(toastSaying(UNAVAILABLE.title))
    .toHaveAttribute("data-removed", "false");
});

const LAPSING: Notice = { ...UNAVAILABLE, mayLapse: true };

function setPageHidden(isHidden: boolean): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (isHidden ? "hidden" : "visible"),
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

test("on Android lets a warning that may lapse go after the Undo time", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToastsOn("android");
  notices.show(LAPSING);
  await expect.element(toastSaying(LAPSING.title)).toBeVisible();

  vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
  await expect
    .element(toastSaying(LAPSING.title))
    .toHaveAttribute("data-removed", "false");
  vi.advanceTimersByTime(1);

  await expect
    .element(toastSaying(LAPSING.title))
    .toHaveAttribute("data-removed", "true");
});

test.each([true, false])(
  "an Undo offer that waits while hidden (%s) keeps its whole time for when the page is seen",
  async (waitsWhileHidden) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const notices = await renderToastsOn("android");
    const title = "Library restored";
    setPageHidden(true);
    try {
      notices.offerUndo({ title, undo: () => undefined, waitsWhileHidden });
      await expect.element(toastSaying(title)).toBeInTheDocument();
      vi.advanceTimersByTime(UNDO_WINDOW_MS);
      await expect
        .element(toastSaying(title))
        .toHaveAttribute("data-removed", String(!waitsWhileHidden));
    } finally {
      setPageHidden(false);
    }
    if (!waitsWhileHidden) {
      return;
    }
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    await expect
      .element(toastSaying(title))
      .toHaveAttribute("data-removed", "false");
    vi.advanceTimersByTime(1);
    await expect
      .element(toastSaying(title))
      .toHaveAttribute("data-removed", "true");
  },
);

test("on Android keeps a warning that says a change didn't happen until it's dismissed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToastsOn("android");
  notices.show(UNAVAILABLE);
  await expect.element(toastSaying(UNAVAILABLE.title)).toBeVisible();

  vi.advanceTimersByTime(UNDO_WINDOW_MS * 10);

  await expect
    .element(toastSaying(UNAVAILABLE.title))
    .toHaveAttribute("data-removed", "false");
});

test("keeps a warning with an action until it's dismissed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToastsOn("android");
  notices.show({ ...LAPSING, action: START_OVER });
  await expect.element(toastSaying(LAPSING.title)).toBeVisible();

  vi.advanceTimersByTime(UNDO_WINDOW_MS * 10);

  await expect
    .element(toastSaying(LAPSING.title))
    .toHaveAttribute("data-removed", "false");
});

test("keeps a warning that may lapse until it's dismissed off Android", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(LAPSING);
  await expect.element(toastSaying(LAPSING.title)).toBeVisible();

  vi.advanceTimersByTime(UNDO_WINDOW_MS * 10);

  await expect
    .element(toastSaying(LAPSING.title))
    .toHaveAttribute("data-removed", "false");
});

test("lets the next notice show once it lapsed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToastsOn("android");
  notices.show(LAPSING);
  notices.show(READY);
  await expect.element(toastSaying(LAPSING.title)).toBeVisible();
  await expect.element(toastSaying(READY.title)).not.toBeInTheDocument();

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(toastSaying(READY.title)).toBeVisible();
});

test("holds a lapsing Android warning while focus is in it", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToastsOn("android");
  notices.show(LAPSING);
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  await expect.element(dismiss).toBeVisible();
  dismiss.element().focus();
  flushSync();

  vi.advanceTimersByTime(UNDO_WINDOW_MS * 3);

  await expect
    .element(toastSaying(LAPSING.title))
    .toHaveAttribute("data-removed", "false");
});

test("holds a lapsing Android warning while the app is hidden, then gives it its whole window", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const notices = await renderToastsOn("android");
    notices.show(LAPSING);
    await expect.element(toastSaying(LAPSING.title)).toBeVisible();
    vi.advanceTimersByTime(UNDO_WINDOW_MS / 2);

    setPageHidden(true);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 6);
    await expect
      .element(toastSaying(LAPSING.title))
      .toHaveAttribute("data-removed", "false");
    setPageHidden(false);
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    await expect
      .element(toastSaying(LAPSING.title))
      .toHaveAttribute("data-removed", "false");
    vi.advanceTimersByTime(1);

    await expect
      .element(toastSaying(LAPSING.title))
      .toHaveAttribute("data-removed", "true");
  } finally {
    Reflect.deleteProperty(document, "visibilityState");
  }
});

test("waits for the app to come back before a warning shown while hidden starts to lapse", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const notices = await renderToastsOn("android");
    setPageHidden(true);
    notices.show(LAPSING);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 6);
    setPageHidden(false);

    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);

    await expect
      .element(toastSaying(LAPSING.title))
      .toHaveAttribute("data-removed", "false");
  } finally {
    Reflect.deleteProperty(document, "visibilityState");
  }
});

test("spreads the stack while focus is in it", async () => {
  const notices = await renderToasts();
  notices.show(titled("First"));
  notices.show(titled("Second"));
  const dismiss = page.getByRole("button", { name: "Dismiss" }).first();
  await expect.element(dismiss).toBeVisible();

  dismiss.element().focus();

  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-expanded", "true");
});

test("holds every toast while the pointer is over the stack", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(titled("First"));
  notices.show(titled("Second"));
  await userEvent.hover(toastSaying("Second"));
  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-expanded", "true");

  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-removed", "false");
  await expect
    .element(toastSaying("Second"))
    .toHaveAttribute("data-removed", "false");
});

test.for(["macos", "linux"] as const)(
  "keeps a touched notice on %s until a touch elsewhere",
  async (platform) => {
    await page.viewport(TABLET.width, TABLET.height);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const notices = await renderToastsOn(platform);
    notices.show(READY);
    await expect.element(toastSaying(READY.title)).toBeVisible();

    touch(toastSaying(READY.title).element());
    flushSync();
    vi.advanceTimersByTime(2 * NOTICE_WINDOW_MS);
    expect(notices.onScreen).toHaveLength(1);
    touch(document.body);
    flushSync();
    vi.advanceTimersByTime(NOTICE_WINDOW_MS);

    expect(notices.onScreen).toEqual([]);
  },
);

test.for(["ios", "android"] as const)(
  "keeps a touched Undo on %s while the finger is down, then gives it its whole window",
  async (platform) => {
    await page.viewport(TABLET.width, TABLET.height);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const notices = await renderToastsOn(platform);
    const title = "Letters deleted";
    notices.offerUndo({ title, undo: () => undefined });
    await expect.element(toastSaying(title)).toBeVisible();
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);

    putFingerOn(toastSaying(title).element());
    flushSync();
    vi.advanceTimersByTime(3 * UNDO_WINDOW_MS);
    expect(notices.onScreen).toHaveLength(1);
    liftFingerFrom(toastSaying(title).element());
    flushSync();
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(notices.onScreen).toHaveLength(1);
    vi.advanceTimersByTime(1);

    expect(notices.onScreen).toEqual([]);
  },
);

test("lets a toast that comes up under a mouse at rest lapse", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  const before = titled("Before");
  notices.show(before);
  await userEvent.hover(toastSaying("Before"));
  notices.withdraw(before);
  await expect.element(toastSaying("Before")).not.toBeInTheDocument();
  notices.show(READY);
  await expect.element(toastSaying(READY.title)).toBeVisible();
  reportMouseAtRestOver(toastSaying(READY.title));

  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  expect(notices.onScreen).toEqual([]);
});

test("does not start a notice's time again when another page takes it over", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = new Notices();
  const left = await render(Toasts, {
    notices,
    platform: "linux",
    theme: "light",
  });
  notices.show(READY);
  vi.advanceTimersByTime(NOTICE_WINDOW_MS - 1);
  await left.unmount();
  await render(Toasts, { notices, platform: "linux", theme: "light" });
  flushSync();

  vi.advanceTimersByTime(1);

  expect(notices.onScreen).toEqual([]);
});

test("holds every toast while focus is in the stack", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(titled("First"));
  notices.show(titled("Second"));
  const dismiss = page.getByRole("button", { name: "Dismiss" }).first();
  await expect.element(dismiss).toBeVisible();
  dismiss.element().focus();
  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-expanded", "true");

  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  await expect
    .element(toastSaying("First"))
    .toHaveAttribute("data-removed", "false");
});

test("starts the wait again once focus leaves the stack", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderToasts();
  notices.show(READY);
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  await expect.element(dismiss).toBeVisible();
  dismiss.element().focus();
  await expect
    .element(toastSaying(READY.title))
    .toHaveAttribute("data-expanded", "true");
  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  placeOnPage("button").focus();
  await expect
    .element(toastSaying(READY.title))
    .toHaveAttribute("data-expanded", "false");
  vi.advanceTimersByTime(NOTICE_WINDOW_MS);

  await expect
    .element(toastSaying(READY.title))
    .toHaveAttribute("data-removed", "true");
});

test.each<{ platform: Platform; size: typeof PHONE; screen: string }>([
  { platform: "linux", size: PHONE, screen: "phone" },
  { platform: "ios", size: PHONE, screen: "phone" },
  { platform: "android", size: TABLET, screen: "tablet" },
])(
  "lines a one-line toast's icon up with its title, action and dismiss on $platform at $screen width",
  async ({ platform, size }) => {
    await page.viewport(size.width, size.height);
    const notices = await renderToastsOn(platform);
    notices.show({ ...PAGE_12, action: START_OVER });
    const toast = toastSaying(PAGE_12.title);
    await expect.element(toast).toBeVisible();

    const icon = middleOf(iconOf(toast));

    const title = toast.getByText(PAGE_12.title, { exact: true });
    const action = toast.getByRole("button", { name: START_OVER.label });
    const dismiss = toast.getByRole("button", { name: "Dismiss" });
    expect(icon).toBeCloseTo(middleOf(title.element()), 0);
    expect(icon).toBeCloseTo(middleOf(action.element()), 0);
    expect(icon).toBeCloseTo(middleOf(dismiss.element()), 0);
  },
);

test("lines a one-line toast's icon up with its title and dismiss when it has no action", async () => {
  const notices = await renderToastsOn("linux");
  notices.show(PAGE_12);
  const toast = toastSaying(PAGE_12.title);
  await expect.element(toast).toBeVisible();

  const icon = middleOf(iconOf(toast));

  const title = toast.getByText(PAGE_12.title, { exact: true });
  const dismiss = toast.getByRole("button", { name: "Dismiss" });
  expect(icon).toBeCloseTo(middleOf(title.element()), 0);
  expect(icon).toBeCloseTo(middleOf(dismiss.element()), 0);
});

test("keeps a two-line toast's icon on its title and centres the action on its words", async () => {
  const notices = await renderToastsOn("linux");
  notices.show({ ...BACK_ON_PAGE, body: "Volume 5", action: START_OVER });
  const toast = toastSaying(BACK_ON_PAGE.title);
  await expect.element(toast).toBeVisible();

  const title = toast.getByText(BACK_ON_PAGE.title, { exact: true }).element();
  const body = toast.getByText("Volume 5", { exact: true }).element();
  const action = toast.getByRole("button", { name: START_OVER.label });

  const wordsTop = title.getBoundingClientRect().top;
  const wordsBottom = body.getBoundingClientRect().bottom;
  expect(middleOf(iconOf(toast))).toBeCloseTo(middleOf(title), 0);
  expect(middleOf(action.element())).toBeCloseTo(
    (wordsTop + wordsBottom) / 2,
    0,
  );
});

test("sets a plain toast in 14px type with its body muted and a 24px action on a desktop", async () => {
  const notices = await renderToastsOn("linux");
  notices.show({ ...BACK_ON_PAGE, body: "Volume 5", action: START_OVER });
  const toast = toastSaying(BACK_ON_PAGE.title);
  await expect.element(toast).toBeVisible();

  const title = toast.getByText(BACK_ON_PAGE.title, { exact: true }).element();
  const body = toast.getByText("Volume 5", { exact: true }).element();
  const action = toast
    .getByRole("button", { name: START_OVER.label })
    .element();
  const titleStyle = getComputedStyle(title);
  const bodyStyle = getComputedStyle(body);
  const actionStyle = getComputedStyle(action);

  expect({
    title: [titleStyle.fontSize, titleStyle.fontWeight],
    body: [bodyStyle.fontSize, bodyStyle.color],
    action: [
      action.getBoundingClientRect().height,
      actionStyle.borderTopLeftRadius,
      actionStyle.fontSize,
      actionStyle.fontWeight,
      actionStyle.backgroundColor,
    ],
  }).toEqual({
    title: ["14px", "500"],
    body: ["14px", tokenColour("--muted-foreground")],
    action: [24, "4px", "12px", "500", tokenColour("--primary")],
  });
});

function cornerOf(element: Element): number {
  return Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
}

test.each<{ platform: Platform; corner: number }>([
  { platform: "linux", corner: 8 },
  { platform: "macos", corner: 10 },
])(
  "rounds a toast's corners by $corner px on $platform",
  async ({ platform, corner }) => {
    const notices = await renderToastsOn(platform);
    notices.show(READY);
    const toast = toastSaying(READY.title);
    await expect.element(toast).toBeVisible();

    const card = cardOf(toast);

    expect(cornerOf(card)).toBe(corner);
  },
);

function typeOf(element: Element): string[] {
  const style = getComputedStyle(element);
  return [
    style.fontSize,
    style.lineHeight,
    style.fontWeight,
    style.letterSpacing,
  ];
}

test("draws a one-line toast on an iOS phone as a 48 tall glass capsule rounded by half its height with a 36 tall raised action", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("ios");
  notices.show({ ...PAGE_12, action: START_OVER });
  const toast = toastSaying(PAGE_12.title);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);
  const title = toast.getByText(PAGE_12.title, { exact: true }).element();
  const action = toast
    .getByRole("button", { name: START_OVER.label })
    .element();

  expect(getComputedStyle(card).backgroundColor).toBe(
    "rgba(248, 248, 250, 0.85)",
  );
  expect(getComputedStyle(card).backdropFilter).toContain("blur(");
  expect(getComputedStyle(card).borderTopWidth).toBe("0px");
  expect(card.getBoundingClientRect().height).toBeCloseTo(48, 0);
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("24px");
  expect(getComputedStyle(title).color).toBe("rgb(0, 0, 0)");
  expect(typeOf(title)).toEqual(["15px", "20px", "590", "-0.23px"]);
  expect(action.getBoundingClientRect().height).toBeCloseTo(36, 0);
  expect(getComputedStyle(action).backgroundColor).toBe("rgb(255, 255, 255)");
  expect(getComputedStyle(action).color).toBe("rgb(47, 111, 79)");
  expect(typeOf(action)).toEqual(["15px", "20px", "590", "-0.23px"]);
});

test("rounds an iOS phone toast whose title wraps as a card as tall as one with a second line, its icon on the first line", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.style.setProperty(
    "--platform-font",
    WIDE_FALLBACK_FONT,
  );
  const notices = await renderToastsOn("ios");
  notices.show({ ...BACK_ON_PAGE, title: LONG_TITLE, action: START_OVER });
  const toast = toastSaying(LONG_TITLE);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);
  const title = toast.getByText(LONG_TITLE, { exact: true }).element();
  const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
  const firstLineMiddle = title.getBoundingClientRect().top + lineHeight / 2;

  expect(title.getBoundingClientRect().height).toBeCloseTo(2 * lineHeight, 0);
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("24px");
  expect(card.getBoundingClientRect().height).toBeCloseTo(60, 0);
  expect(middleOf(iconOf(toast))).toBeCloseTo(firstLineMiddle, 0);
});

test("rounds an iOS phone toast with a second line to the grouped card's corner", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("ios");
  notices.show(UNAVAILABLE);
  const toast = toastSaying(UNAVAILABLE.title);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);
  const body = toast
    .getByText(UNAVAILABLE.body ?? "", { exact: true })
    .element();

  expect(getComputedStyle(card).backgroundColor).toBe(
    "rgba(248, 248, 250, 0.85)",
  );
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("26px");
  expect(getComputedStyle(body).color).toBe("rgb(0, 0, 0)");
  expect(typeOf(body)).toEqual(["13px", "18px", "400", "-0.08px"]);
});

test("draws a toast on an Android phone as Material 3's snackbar, inverse with no icon and a 40 tall text action", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...READY, action: START_OVER });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);
  const title = toast.getByText(READY.title, { exact: true }).element();
  const body = toast.getByText(READY.body ?? "", { exact: true }).element();
  const action = toast
    .getByRole("button", { name: START_OVER.label })
    .element();

  expect(getComputedStyle(card).backgroundColor).toBe("rgb(11, 15, 12)");
  expect(getComputedStyle(card).borderTopLeftRadius).toBe("4px");
  expect(card.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
  expect(iconOf(toast).getBoundingClientRect().width).toBe(0);
  expect(getComputedStyle(title).color).toBe("rgb(154, 158, 153)");
  expect(typeOf(title)).toEqual(["14px", "20px", "400", "0.25px"]);
  expect(getComputedStyle(body).color).toBe("rgb(154, 158, 153)");
  expect(action.getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(getComputedStyle(action).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(action).color).toBe("rgb(188, 249, 211)");
  expect(typeOf(action)).toEqual(["14px", "20px", "500", "0.1px"]);
});

test("draws a warning on an Android phone as the same snackbar with its action under the words", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...UNAVAILABLE, action: START_OVER });
  const toast = toastSaying(UNAVAILABLE.title);
  await expect.element(toast).toBeVisible();

  const card = getComputedStyle(cardOf(toast));
  const action = toast
    .getByRole("button", { name: START_OVER.label })
    .element();

  expect(card.backgroundColor).toBe("rgb(11, 15, 12)");
  expect(action.getBoundingClientRect().height).toBeCloseTo(40, 0);
  expect(getComputedStyle(action).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(action).color).toBe("rgb(188, 249, 211)");
});

const SNACKBAR = {
  oneLine: 48,
  wordsBlock: 14,
  start: 16,
  end: 8,
  gap: 4,
  button: 40,
  icon: 24,
  stackEdge: 4,
} as const;

function boxOf(element: Element): DOMRect {
  return element.getBoundingClientRect();
}

function dismissOf(toast: Locator): Element {
  return toast.getByRole("button", { name: "Dismiss" }).element();
}

test("sets Undo 4px before a 40px Dismiss that ends 8px inside an Android phone's one-line snackbar", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.offerUndo({ title: "Letters deleted", undo: () => undefined });
  const toast = toastSaying("Letters deleted");
  await expect.element(toast).toBeVisible();

  const card = boxOf(cardOf(toast));
  const undo = boxOf(toast.getByRole("button", { name: "Undo" }).element());
  const dismiss = boxOf(dismissOf(toast));
  const cross = boxOf(
    dismissOf(toast).querySelector("svg, [data-icon]") ?? cardOf(toast),
  );
  const words = boxOf(toast.getByText("Letters deleted").element());

  expect(card.height).toBeCloseTo(SNACKBAR.oneLine, 0);
  expect(words.left - card.left).toBeCloseTo(SNACKBAR.start, 0);
  expect(dismiss.width).toBeCloseTo(SNACKBAR.button, 0);
  expect(dismiss.height).toBeCloseTo(SNACKBAR.button, 0);
  expect(cross.width).toBeCloseTo(SNACKBAR.icon, 0);
  expect(card.right - dismiss.right).toBeCloseTo(SNACKBAR.end, 0);
  expect(dismiss.left - undo.right).toBeCloseTo(SNACKBAR.gap, 0);
  expect(middleOf(cardOf(toast))).toBeCloseTo(middleOf(dismissOf(toast)), 0);
  expect(getComputedStyle(dismissOf(toast)).opacity).toBe("1");
});

test("runs an Android phone Undo snackbar's title into its body as one paragraph, 14px above and below, when the offer asks", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.offerUndo({
    title: READY.title,
    body: READY.body ?? "",
    runsIntoTitle: true,
    undo: () => undefined,
  });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const paragraph = toast.getByText(
    "Sample Library is ready. Every comic in it can be read now.",
    { exact: true },
  );
  const card = boxOf(cardOf(toast));
  const words = boxOf(paragraph.element());

  await expect.element(paragraph).toBeVisible();
  expect(words.top - card.top).toBeCloseTo(SNACKBAR.wordsBlock, 0);
  expect(card.bottom - words.bottom).toBeCloseTo(SNACKBAR.wordsBlock, 0);
});

test("sets an Android phone snackbar's body on its own line under the title", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show(READY);
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = boxOf(toast.getByText(READY.title, { exact: true }).element());
  const body = boxOf(
    toast.getByText(READY.body ?? "", { exact: true }).element(),
  );

  expect(
    toast.getByText(`${READY.title}. ${READY.body ?? ""}`).elements(),
  ).toEqual([]);
  expect(body.top).toBeCloseTo(title.bottom, 0);
  expect(body.left).toBeCloseTo(title.left, 0);
});

test("sets an Android phone Undo snackbar's body on its own line under the title, Undo beside them", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.offerUndo({
    title: READY.title,
    body: READY.body ?? "",
    undo: () => undefined,
  });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = boxOf(toast.getByText(READY.title, { exact: true }).element());
  const body = boxOf(
    toast.getByText(READY.body ?? "", { exact: true }).element(),
  );
  const undo = boxOf(toast.getByRole("button", { name: "Undo" }).element());

  expect(body.top).toBeCloseTo(title.bottom, 0);
  expect(undo.left).toBeGreaterThanOrEqual(Math.max(title.right, body.right));
  expect(undo.top).toBeLessThan(body.bottom);
});

test("sets an Undo-off Android phone snackbar's body on its own line", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.platform = "android";
  const notices = new Notices(() => ({ ...NEW_UNDO_RULES, isOffered: false }));
  await render(Toasts, { notices, platform: "android", theme: "light" });
  notices.offerUndo({
    title: READY.title,
    body: READY.body ?? "",
    undo: () => undefined,
  });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = boxOf(toast.getByText(READY.title, { exact: true }).element());
  const body = boxOf(
    toast.getByText(READY.body ?? "", { exact: true }).element(),
  );

  expect(body.top).toBeCloseTo(title.bottom, 0);
});

for (const textScale of ["1", "1.3", "2"]) {
  test(`keeps a two-line Android phone Undo snackbar's words clear of Undo and inside a 360 wide screen at text scale ${textScale}`, async () => {
    await page.viewport(NARROW_PHONE.width, NARROW_PHONE.height);
    document.documentElement.style.setProperty("--text-scale", textScale);
    const notices = await renderToastsOn("android");
    notices.offerUndo({
      title: READY.title,
      body: READY.body ?? "",
      undo: () => undefined,
    });
    const toast = toastSaying(READY.title);
    await expect.element(toast).toBeVisible();

    const card = boxOf(cardOf(toast));
    const title = boxOf(
      toast.getByText(READY.title, { exact: true }).element(),
    );
    const body = boxOf(
      toast.getByText(READY.body ?? "", { exact: true }).element(),
    );
    const undo = boxOf(toast.getByRole("button", { name: "Undo" }).element());

    expect(undo.left).toBeGreaterThanOrEqual(Math.max(title.right, body.right));
    expect(undo.right).toBeLessThanOrEqual(card.right);
    expect(body.bottom).toBeLessThanOrEqual(card.bottom);
    expect(card.left).toBeGreaterThanOrEqual(0);
    expect(card.right).toBeLessThanOrEqual(NARROW_PHONE.width);
  });
}

test("keeps the title and body apart on an iPhone even when a notice runs them together on an Android phone", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("ios");
  notices.show({ ...READY, runsIntoTitle: true });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = boxOf(toast.getByText(READY.title, { exact: true }).element());
  const body = boxOf(
    toast.getByText(READY.body ?? "", { exact: true }).element(),
  );

  expect(body.top).toBeGreaterThanOrEqual(title.bottom - 1);
  expect(body.left).toBeCloseTo(title.left, 0);
});

test("sets an Android phone snackbar's detail as its own paragraph under the body", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({
    ...READY,
    body: "Code R-8M4T",
    detail: "Kept in Your reports",
  });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = toast.getByText(READY.title, { exact: true }).element();
  const body = toast.getByText("Code R-8M4T", { exact: true }).element();
  const detail = toast
    .getByText("Kept in Your reports", { exact: true })
    .element();

  expect(detail.tagName).toBe("P");
  expect(boxOf(body).top).toBeCloseTo(boxOf(title).bottom, 0);
  expect(boxOf(detail).top).toBeCloseTo(boxOf(body).bottom, 0);
  expect(boxOf(detail).left).toBeCloseTo(boxOf(body).left, 0);
});

test("still gives screen readers a run-in Android phone snackbar's title and body as two lines, each once", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...READY, runsIntoTitle: true });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const title = toast.getByText(READY.title);
  const body = toast.getByText(READY.body ?? "");
  const joiner = toast.getByText(". ", { exact: true });

  expect(title.elements()).toHaveLength(1);
  expect(body.elements()).toHaveLength(1);
  expect(title.element().closest("[aria-hidden=true]")).toBeNull();
  expect(body.element().closest("[aria-hidden=true]")).toBeNull();
  expect(joiner.element().getAttribute("aria-hidden")).toBe("true");
});

test("keeps the title and body apart on an Android tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...READY, runsIntoTitle: true });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  await expect
    .element(toast.getByText(READY.title, { exact: true }))
    .toBeVisible();
  await expect
    .element(toast.getByText(READY.body ?? "", { exact: true }))
    .toBeVisible();
});

test("stacks an Android phone warning's action under its words, 8px from the end and 4px from the bottom, with Dismiss at the top end", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...UNAVAILABLE, action: START_OVER });
  const toast = toastSaying(UNAVAILABLE.title);
  await expect.element(toast).toBeVisible();

  const card = boxOf(cardOf(toast));
  const title = boxOf(
    toast.getByText(UNAVAILABLE.title, { exact: true }).element(),
  );
  const body = boxOf(
    toast.getByText(UNAVAILABLE.body ?? "", { exact: true }).element(),
  );
  const action = boxOf(
    toast.getByRole("button", { name: START_OVER.label }).element(),
  );
  const dismiss = boxOf(dismissOf(toast));

  expect(title.top - card.top).toBeCloseTo(SNACKBAR.wordsBlock, 0);
  expect(body.top).toBeCloseTo(title.bottom, 0);
  expect(action.top - body.bottom).toBeCloseTo(SNACKBAR.stackEdge, 0);
  expect(card.bottom - action.bottom).toBeCloseTo(SNACKBAR.stackEdge, 0);
  expect(card.right - action.right).toBeCloseTo(SNACKBAR.end, 0);
  expect(dismiss.top - card.top).toBeCloseTo(SNACKBAR.stackEdge, 0);
  expect(card.right - dismiss.right).toBeCloseTo(SNACKBAR.end, 0);
  expect(dismiss.left - title.right).toBeGreaterThanOrEqual(SNACKBAR.gap);
});

test("keeps a stacked Android phone notice's title and body on two lines, as the stacked frame draws them, with the action under them", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...READY, action: START_OVER });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const card = boxOf(cardOf(toast));
  const title = boxOf(toast.getByText(READY.title, { exact: true }).element());
  const body = boxOf(
    toast.getByText(READY.body ?? "", { exact: true }).element(),
  );
  const action = boxOf(
    toast.getByRole("button", { name: START_OVER.label }).element(),
  );

  expect(
    toast.getByText(`${READY.title}. ${READY.body ?? ""}`).elements(),
  ).toEqual([]);
  expect(title.width).toBeGreaterThan(1);
  expect(body.width).toBeGreaterThan(1);
  expect(body.top).toBeCloseTo(title.bottom, 0);
  expect(action.top).toBeGreaterThanOrEqual(body.bottom);
  expect(card.right - action.right).toBeCloseTo(SNACKBAR.end, 0);
  expect(card.bottom - action.bottom).toBeCloseTo(SNACKBAR.stackEdge, 0);
});

test("keeps a toast's shared look on a Linux window as narrow as a phone", async () => {
  await page.viewport(PHONE.width, PHONE.height);
  const notices = await renderToastsOn("linux");
  notices.show(READY);
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const card = getComputedStyle(cardOf(toast));

  expect(card.backgroundColor).toBe(colourOf("--card"));
  expect(card.backdropFilter).toBe("none");
});

test("draws a toast on an iOS tablet as a pill", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("ios");
  notices.show(BACK_ON_PAGE);
  const toast = toastSaying(BACK_ON_PAGE.title);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);

  expect(getComputedStyle(card).backgroundColor).toBe(colourOf("--card"));
  expect(cornerOf(card)).toBeGreaterThanOrEqual(
    card.getBoundingClientRect().height / 2,
  );
});

test("rounds a warning toast on an iOS tablet like a sheet rather than a pill", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("ios");
  notices.show(UNAVAILABLE);
  const toast = toastSaying(UNAVAILABLE.title);
  await expect.element(toast).toBeVisible();

  const card = cardOf(toast);

  expect(cornerOf(card)).toBe(IOS_SHEET_CORNER);
});

test("sets a plain toast on an Android tablet in 14px type with a 48px semibold action", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...BACK_ON_PAGE, action: START_OVER });
  const toast = toastSaying(BACK_ON_PAGE.title);
  await expect.element(toast).toBeVisible();

  const title = toast.getByText(BACK_ON_PAGE.title, { exact: true }).element();
  const action = toast
    .getByRole("button", { name: START_OVER.label })
    .element();
  const titleStyle = getComputedStyle(title);
  const actionStyle = getComputedStyle(action);

  expect({
    title: [titleStyle.fontSize, titleStyle.fontWeight],
    action: [
      action.getBoundingClientRect().height,
      actionStyle.fontSize,
      actionStyle.fontWeight,
    ],
  }).toEqual({
    title: ["14px", "500"],
    action: [48, "14px", "600"],
  });
});

test("draws a plain toast on an Android tablet inverse at 4px corners with a quieter body and action", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...READY, action: START_OVER });
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const card = getComputedStyle(cardOf(toast));
  const title = getComputedStyle(
    toast.getByText(READY.title, { exact: true }).element(),
  );
  const body = getComputedStyle(
    toast.getByText("Every comic in it can be read now.").element(),
  );
  const action = getComputedStyle(
    toast.getByRole("button", { name: START_OVER.label }).element(),
  );

  expect(card.backgroundColor).toBe(colourOf("--foreground"));
  expect(card.borderTopColor).toBe("rgba(0, 0, 0, 0)");
  expect(card.borderTopLeftRadius).toBe("4px");
  expect(title.color).toBe(colourOf("--background"));
  expect(body.color).toBe(colourOf("--color-snackbar-muted"));
  expect(body.opacity).toBe("1");
  expect(action.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(action.color).toBe(colourOf("--android-inverse-primary"));
  expect(action.fontWeight).toBe("600");
});

test.each(["light", "dark"] as const)(
  "keeps a plain toast's action readable against the Android snackbar in the %s theme",
  async (theme) => {
    document.documentElement.dataset.theme = theme;
    await page.viewport(TABLET.width, TABLET.height);
    const notices = await renderToastsOn("android");
    notices.show({ ...READY, action: START_OVER });
    const toast = toastSaying(READY.title);
    await expect.element(toast).toBeVisible();

    const action = toast
      .getByRole("button", { name: START_OVER.label })
      .element();
    const surface = getComputedStyle(cardOf(toast)).backgroundColor;

    expect(compositedContrast(action, [surface])).toBeGreaterThanOrEqual(
      MIN_TEXT_CONTRAST,
    );
  },
);

test("keeps a warning's own colours and filled action on an Android tablet, at the snackbar's 4px corners", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.show({ ...UNAVAILABLE, action: START_OVER });
  const toast = toastSaying(UNAVAILABLE.title);
  await expect.element(toast).toBeVisible();

  const card = getComputedStyle(cardOf(toast));
  const action = getComputedStyle(
    toast.getByRole("button", { name: START_OVER.label }).element(),
  );

  expect(card.backgroundColor).toBe(colourOf("--color-warning-soft"));
  expect(card.borderTopLeftRadius).toBe("4px");
  expect(action.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
});

test("draws a plain notice's icon on an Android tablet in the snackbar's inverse primary", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.show(READY);
  const toast = toastSaying(READY.title);
  await expect.element(toast).toBeVisible();

  const icon = getComputedStyle(iconOf(toast));

  expect(icon.color).toBe(colourOf("--android-inverse-primary"));
});

test("draws the undo icon on an Android tablet in the snackbar's muted ink", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderToastsOn("android");
  notices.offerUndo({ title: "Letters deleted", undo: () => undefined });
  const toast = toastSaying("Letters deleted");
  await expect.element(toast).toBeVisible();

  const icon = getComputedStyle(iconOf(toast));

  expect(icon.color).toBe(colourOf("--color-snackbar-muted"));
});

test.each<{
  platform: Platform;
  size: typeof PHONE;
  screen: string;
  edge: string;
}>([
  { platform: "ios", size: PHONE, screen: "phone", edge: "top" },
  { platform: "ios", size: TABLET, screen: "tablet", edge: "bottom" },
  { platform: "android", size: PHONE, screen: "phone", edge: "bottom" },
  { platform: "linux", size: PHONE, screen: "phone", edge: "bottom" },
])(
  "brings a toast in from the $edge on $platform at $screen width",
  async ({ platform, size, edge }) => {
    await page.viewport(size.width, size.height);
    const notices = await renderToastsOn(platform);
    notices.show(READY);
    await expect.element(toastSaying(READY.title)).toBeVisible();

    const toaster = document.querySelector("[data-sonner-toaster]");

    expect(toaster?.getAttribute("data-y-position")).toBe(edge);
  },
);

test("shows one notice at a time on Android and the next once the front one is gone", async () => {
  const notices = new Notices(undefined, "toasts", true);
  await render(Toasts, { notices, platform: "android", theme: "light" });
  const first = titled("First");

  notices.show(first);
  notices.show(titled("Second"));

  await expect.element(toastSaying("First")).toBeVisible();
  expect(page.getByRole("listitem").elements()).toHaveLength(1);

  notices.withdraw(first);

  await expect.element(toastSaying("Second")).toBeVisible();
  await expect.poll(() => page.getByRole("listitem").elements().length).toBe(1);
});

test("drops a waiting notice that is withdrawn before its turn", async () => {
  const notices = new Notices(undefined, "toasts", true);
  await render(Toasts, { notices, platform: "android", theme: "light" });
  const first = titled("First");
  const second = titled("Second");

  notices.show(first);
  notices.show(second);
  notices.withdraw(second);
  notices.withdraw(first);

  await expect.poll(() => page.getByRole("listitem").elements().length).toBe(0);
});

for (const { how, isScreenReaderOn, politeness } of [
  {
    how: "unspoken to a screen reader that heard it before",
    isScreenReaderOn: true,
    politeness: "off",
  },
  {
    how: "to be read out where no screen reader was on to hear it",
    isScreenReaderOn: false,
    politeness: "assertive",
  },
]) {
  test(`brings a warning back after an offer closed on an Android phone, ${how}`, async () => {
    const notices = await madeWayOnAndroid(isScreenReaderOn);
    const committed = vi.fn();
    const offer = toastSaying("Letters deleted");
    notices.offerUndo({
      title: "Letters deleted",
      undo: () => undefined,
      commit: committed,
    });
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    await expect.element(offer).toBeVisible();
    expect(committed).not.toHaveBeenCalled();

    await offer.getByRole("button", { name: "Dismiss" }).click();

    await expect.poll(() => politenessOf(UNAVAILABLE)).toBe(politeness);
    expect(committed).toHaveBeenCalledOnce();
  });
}

test("reads a warning out again that its owner took away while it was aside and shows anew", async () => {
  const notices = await madeWayOnAndroid(true);
  notices.offerUndo({ title: "Letters deleted", undo: () => undefined });
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await expect.element(toastSaying("Letters deleted")).toBeVisible();
  notices.withdraw(UNAVAILABLE);
  notices.undo();

  notices.show(UNAVAILABLE);

  await expect.poll(() => politenessOf(UNAVAILABLE)).toBe("assertive");
});

function politenessOf(notice: Notice): string | null | undefined {
  return [
    ...document.querySelectorAll("[data-sonner-toast][data-removed='false']"),
  ]
    .find(({ textContent }) => textContent.includes(notice.title))
    ?.getAttribute("aria-live");
}

/** Shows a warning that makes way for the next offer though a screen reader may be on, as the reader asked for. */
async function madeWayOnAndroid(isScreenReaderOn: boolean) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.platform = "android";
  const notices = new Notices(
    () => ({ ...NEW_UNDO_RULES, waitsForScreenReader: false }),
    undefined,
    undefined,
    () => Promise.resolve(isScreenReaderOn),
  );
  await render(Toasts, { notices, platform: "android", theme: "light" });
  notices.show(UNAVAILABLE);
  await expect.poll(() => politenessOf(UNAVAILABLE)).toBe("assertive");
  return notices;
}
