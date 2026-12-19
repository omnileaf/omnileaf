import { CircleCheck, TriangleAlert } from "@lucide/svelte";
import { tick } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import {
  type Notice,
  NOTICE_WINDOW_MS,
  Notices,
  UNDO_WINDOW_MS,
} from "./notices";
import Toasts from "./Toasts.svelte";

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };

const SNACKBAR_IN_MS = 500;
const SNACKBAR_OUT_MS = 200;
const FAST_SPATIAL_MS = 383;
const REDUCED_FADE_MS = 150;
const SONNER_MS = 400;
const SHORT_SWIPE_PX = 20;
const FAR_SWIPE_PX = 90;
const SLOW_SWIPE_MS = 1000;

const STAYS: Notice = {
  tone: "warning",
  icon: TriangleAlert,
  title: "Sample Library isn't available",
  action: { label: "Start over", run: () => undefined },
};

function plain(title: string): Notice {
  return { tone: "plain", icon: CircleCheck, title };
}

afterEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
  await clearToasts();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
  const root = document.documentElement;
  delete root.dataset.platform;
  delete root.dataset.still;
  delete root.dataset.systemMotion;
  document.body.querySelectorAll("[data-beneath]").forEach((element) => {
    element.remove();
  });
});

async function renderOn(platform: Platform): Promise<Notices> {
  document.documentElement.dataset.platform = platform;
  const notices = new Notices(undefined, "toasts", platform === "android");
  await render(Toasts, { notices, platform, theme: "light" });
  return notices;
}

async function reduceMotionInTheMediaQuery(): Promise<void> {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
}

function toastSaying(text: string) {
  return page.getByRole("listitem").filter({ hasText: text });
}

function toastElement(text: string): HTMLElement {
  const element = toastSaying(text).element();
  if (!(element instanceof HTMLElement)) {
    throw new Error(`no toast says ${text}`);
  }
  return element;
}

const EASE_PLACES = 3;

function roundedEase(ease: string): string {
  return ease.replace(/\d+\.\d+/g, (number) =>
    String(Number(Number(number).toFixed(EASE_PLACES))),
  );
}

function easeDrawn(name: string): string {
  const probe = document.createElement("div");
  probe.style.transitionTimingFunction = `var(--native-ease-${name})`;
  document.body.append(probe);
  const drawn = getComputedStyle(probe).transitionTimingFunction;
  probe.remove();
  return roundedEase(drawn);
}

interface Motion {
  readonly name: string;
  readonly ms: number;
  readonly ease: string;
  readonly from: Record<string, string>;
  readonly to: Record<string, string>;
}

const MOVING = ["opacity", "translate", "transform"] as const;

function framed(frame: ComputedKeyframe | undefined): Record<string, string> {
  const values: Record<string, string> = {};
  for (const property of MOVING) {
    const value = frame?.[property];
    if (typeof value === "string") {
      values[property] = value;
    }
  }
  return values;
}

function motionOf(animation: Animation): Motion {
  const effect = animation.effect;
  if (!(effect instanceof KeyframeEffect)) {
    throw new Error("a motion with no keyframes");
  }
  const frames = effect.getKeyframes();
  const timing = effect.getTiming();
  const timed = timing.easing ?? "linear";
  const ease = timed === "linear" ? (frames[0]?.easing ?? timed) : timed;
  return {
    name:
      animation instanceof CSSTransition
        ? animation.transitionProperty
        : animation instanceof CSSAnimation
          ? animation.animationName
          : "scripted",
    ms: Number(timing.duration),
    ease: roundedEase(ease),
    from: framed(frames[0]),
    to: framed(frames.at(-1)),
  };
}

interface Held {
  readonly element: HTMLElement;
  readonly animations: readonly Animation[];
  readonly motions: readonly Motion[];
}

function holdOnceMarked(attribute: string, value: string): Promise<Held> {
  return new Promise((resolve) => {
    const watcher = new MutationObserver((records) => {
      for (const { target } of records) {
        if (
          target instanceof HTMLElement &&
          target.matches("[data-sonner-toast]") &&
          target.getAttribute(attribute) === value
        ) {
          watcher.disconnect();
          const animations = target.getAnimations();
          for (const animation of animations) {
            animation.pause();
          }
          resolve({
            element: target,
            animations,
            motions: animations.map(motionOf),
          });
          return;
        }
      }
    });
    watcher.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: [attribute],
    });
  });
}

function finish(held: Held): void {
  for (const animation of held.animations) {
    animation.finish();
  }
}

function byName(motions: readonly Motion[]): Record<string, Motion> {
  return Object.fromEntries(motions.map((motion) => [motion.name, motion]));
}

function fingerOn(element: HTMLElement) {
  Object.defineProperty(element, "setPointerCapture", {
    configurable: true,
    value: () => undefined,
  });
  const box = element.getBoundingClientRect();
  const at = (down: number): PointerEventInit => ({
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    bubbles: true,
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2 + down,
  });
  return {
    press: () => element.dispatchEvent(new PointerEvent("pointerdown", at(0))),
    drag: async (down: number) => {
      for (const step of [down / 4, down / 2, down]) {
        element.dispatchEvent(new PointerEvent("pointermove", at(step)));
      }
      await tick();
    },
    lift: (down: number) => {
      element.dispatchEvent(new PointerEvent("pointerup", at(down)));
    },
  };
}

function translateYOf(element: Element): number {
  return new DOMMatrix(getComputedStyle(element).transform).m42;
}

async function shownAndSettled(
  notices: Notices,
  notice: Notice,
): Promise<HTMLElement> {
  const entering = holdOnceMarked("data-mounted", "true");
  notices.show(notice);
  finish(await entering);
  return toastElement(notice.title);
}

test("brings a snackbar in on an Android phone over 500 ms on the emphasized decelerate curve, fading in as it rises its own height", async () => {
  const notices = await renderOn("android");
  const entering = holdOnceMarked("data-mounted", "true");

  notices.show(plain("Ready"));
  const { motions } = await entering;

  const decelerate = easeDrawn("emphasized-decelerate");
  expect(byName(motions)).toEqual({
    opacity: {
      name: "opacity",
      ms: SNACKBAR_IN_MS,
      ease: decelerate,
      from: { opacity: "0" },
      to: { opacity: "1" },
    },
    translate: {
      name: "translate",
      ms: SNACKBAR_IN_MS,
      ease: decelerate,
      from: { translate: "0px 100%" },
      to: { translate: "none" },
    },
  });
});

test("fades a snackbar out in place on an Android phone over 200 ms on the emphasized accelerate curve", async () => {
  const notices = await renderOn("android");
  const ready = plain("Ready");
  await shownAndSettled(notices, ready);
  const leaving = holdOnceMarked("data-removed", "true");

  notices.withdraw(ready);
  const { motions } = await leaving;

  expect(motions).toEqual([
    {
      name: "opacity",
      ms: SNACKBAR_OUT_MS,
      ease: easeDrawn("emphasized-accelerate"),
      from: { opacity: "1" },
      to: { opacity: "0" },
    },
  ]);
});

test("brings the next snackbar in on an Android phone only once the one before it has gone", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderOn("android");
  await shownAndSettled(notices, STAYS);
  notices.show(plain("Ready"));
  const leaving = holdOnceMarked("data-removed", "true");

  notices.withdraw(STAYS);
  const held = await leaving;
  await tick();
  await tick();

  expect(toastSaying("Ready").elements()).toHaveLength(0);
  finish(held);
  await expect.element(toastSaying("Ready")).toBeVisible();
});

function placeBeneath(box: DOMRect): HTMLButtonElement {
  const beneath = document.createElement("button");
  beneath.dataset.beneath = "";
  Object.assign(beneath.style, {
    position: "fixed",
    left: `${String(box.left)}px`,
    top: `${String(box.top)}px`,
    width: `${String(box.width)}px`,
    height: `${String(box.height)}px`,
  });
  document.body.prepend(beneath);
  return beneath;
}

function hitAtMiddleOf(box: DOMRect): Element | null {
  return document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
}

for (const [motion, reduce] of [
  ["", () => Promise.resolve()],
  [" under reduced motion", reduceMotionInTheMediaQuery],
] as const) {
  test(`keeps a fading snackbar taking taps${motion}, so nothing beneath it is pressed`, async () => {
    await reduce();
    const notices = await renderOn("android");
    const shown = await shownAndSettled(notices, STAYS);
    const box = shown.getBoundingClientRect();
    placeBeneath(box);
    const leaving = holdOnceMarked("data-removed", "true");

    notices.withdraw(STAYS);
    const { motions } = await leaving;

    expect(motions.map(({ name }) => name)).toEqual(["opacity"]);
    expect(shown.contains(hitAtMiddleOf(box))).toBe(true);
  });
}

test("does nothing when a fading Undo is tapped after its offer lapsed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderOn("android");
  const undo = vi.fn();
  const commit = vi.fn();
  const entering = holdOnceMarked("data-mounted", "true");
  notices.offerUndo({ title: "Removed Sample Series 07", undo, commit });
  finish(await entering);
  const leaving = holdOnceMarked("data-removed", "true");

  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  const { element } = await leaving;
  await tick();
  const button = [...element.querySelectorAll("button")].find(
    (candidate) => candidate.textContent.trim() === "Undo",
  );
  if (button === undefined) {
    throw new Error("the fading snackbar has no Undo");
  }
  expect(button.contains(hitAtMiddleOf(button.getBoundingClientRect()))).toBe(
    true,
  );
  button.click();
  await tick();

  expect({
    undone: undo.mock.calls.length,
    committed: commit.mock.calls.length,
  }).toEqual({ undone: 0, committed: 1 });
});

test("keeps a plain snackbar's five seconds from when it comes in, not from when it was asked for", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderOn("android");
  await shownAndSettled(notices, STAYS);
  notices.show(plain("Ready"));
  const leaving = holdOnceMarked("data-removed", "true");
  notices.withdraw(STAYS);
  const held = await leaving;
  vi.advanceTimersByTime(NOTICE_WINDOW_MS);
  finish(held);
  await expect.element(toastSaying("Ready")).toBeVisible();

  vi.advanceTimersByTime(NOTICE_WINDOW_MS - 1);
  await expect
    .element(toastSaying("Ready"))
    .toHaveAttribute("data-removed", "false");
  vi.advanceTimersByTime(1);

  await expect
    .element(toastSaying("Ready"))
    .toHaveAttribute("data-removed", "true");
});

test("announces each snackbar once as one follows another on an Android phone", async () => {
  const notices = await renderOn("android");
  await shownAndSettled(notices, STAYS);
  const added: Element[] = [];
  const watcher = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element) {
          added.push(
            ...[node, ...node.querySelectorAll("*")].filter((element) =>
              element.matches("[data-sonner-toast]"),
            ),
          );
        }
      }
    }
  });
  watcher.observe(document.body, { subtree: true, childList: true });
  notices.show(plain("Ready"));

  notices.withdraw(STAYS);
  await expect.element(toastSaying("Ready")).toBeVisible();
  watcher.disconnect();

  expect(added).toEqual([toastElement("Ready")]);
  expect(toastElement("Ready").getAttribute("aria-live")).toBe("polite");
});

test("lets a newer Undo offer in on an Android phone once the older one has gone, committing the older change and giving the newer its whole window", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderOn("android");
  const committed: string[] = [];
  const offer = (title: string) => ({
    title,
    undo: () => undefined,
    commit: () => {
      committed.push(title);
    },
  });
  const entering = holdOnceMarked("data-mounted", "true");
  notices.offerUndo(offer("Removed Sample Series 07"));
  finish(await entering);
  const leaving = holdOnceMarked("data-removed", "true");

  notices.offerUndo(offer("Removed Sample Series 08"));
  const held = await leaving;
  await tick();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  expect(toastSaying("Series 08").elements()).toHaveLength(0);
  expect(committed).toEqual(["Removed Sample Series 07"]);
  finish(held);
  await expect.element(toastSaying("Series 08")).toBeVisible();
  vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
  await expect
    .element(toastSaying("Series 08"))
    .toHaveAttribute("data-removed", "false");
  vi.advanceTimersByTime(1);
  await expect
    .element(toastSaying("Series 08"))
    .toHaveAttribute("data-removed", "true");
});

test("undoes the newer change when Undo is asked for while its offer waits for the older one to go", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const notices = await renderOn("android");
  const undone: string[] = [];
  const offer = (title: string) => ({
    title,
    undo: () => {
      undone.push(title);
    },
  });
  const entering = holdOnceMarked("data-mounted", "true");
  notices.offerUndo(offer("Removed Sample Series 07"));
  finish(await entering);
  const leaving = holdOnceMarked("data-removed", "true");
  notices.offerUndo(offer("Removed Sample Series 08"));
  const held = await leaving;

  expect(notices.undoOffer?.title).toBe("Removed Sample Series 08");
  notices.undo();
  finish(held);
  await tick();
  await tick();

  expect(undone).toEqual(["Removed Sample Series 08"]);
  expect(toastSaying("Series 08").elements()).toHaveLength(0);
});

test("lets a swiped snackbar follow the finger on an Android phone, and settle back on fast spatial when let go short", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const notices = await renderOn("android");
  const shown = await shownAndSettled(notices, STAYS);
  const finger = fingerOn(shown);

  finger.press();
  await finger.drag(SHORT_SWIPE_PX);
  expect(translateYOf(shown)).toBe(SHORT_SWIPE_PX);
  expect(shown.getAnimations()).toEqual([]);
  vi.setSystemTime(Date.now() + SLOW_SWIPE_MS);
  const settling = holdOnceMarked("data-swiping", "false");
  finger.lift(SHORT_SWIPE_PX);
  const { motions } = await settling;

  expect(
    motions.map(({ name, ms, ease, from, to }) => ({
      name,
      ms,
      ease,
      fromY: new DOMMatrix(from.transform).m42,
      toY: new DOMMatrix(to.transform).m42,
    })),
  ).toEqual([
    {
      name: "transform",
      ms: FAST_SPATIAL_MS,
      ease: easeDrawn("fast-spatial"),
      fromY: SHORT_SWIPE_PX,
      toY: 0,
    },
  ]);
});

test("sends a snackbar swiped past the threshold off the way it was swiped, over 200 ms on the emphasized accelerate curve", async () => {
  const notices = await renderOn("android");
  const shown = await shownAndSettled(notices, STAYS);
  const finger = fingerOn(shown);
  const going = holdOnceMarked("data-swipe-out", "true");

  finger.press();
  await finger.drag(FAR_SWIPE_PX);
  finger.lift(FAR_SWIPE_PX);
  const { motions } = await going;

  expect(
    motions.map(({ name, ms, ease }) => ({ name, ms, ease })),
  ).toContainEqual({
    name: "swipe-out-down",
    ms: SNACKBAR_OUT_MS,
    ease: easeDrawn("emphasized-accelerate"),
  });
});

test("fades a snackbar in and out over the reduced motion fade without moving it, under the reduced motion media query", async () => {
  await reduceMotionInTheMediaQuery();
  const notices = await renderOn("android");
  const entering = holdOnceMarked("data-mounted", "true");
  notices.show(STAYS);
  const shown = await entering;
  finish(shown);
  const leaving = holdOnceMarked("data-removed", "true");

  notices.withdraw(STAYS);
  const gone = await leaving;

  const fade = {
    name: "opacity",
    ms: REDUCED_FADE_MS,
    ease: easeDrawn("effects"),
  };
  expect({
    in: shown.motions.map(({ name, ms, ease }) => ({ name, ms, ease })),
    out: gone.motions.map(({ name, ms, ease }) => ({ name, ms, ease })),
  }).toEqual({ in: [fade], out: [fade] });
});

test("keeps a swipe under the finger under reduced motion, settling at once when let go short and fading where it was let go past the threshold", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await reduceMotionInTheMediaQuery();
  const notices = await renderOn("android");
  const shown = await shownAndSettled(notices, STAYS);
  const finger = fingerOn(shown);

  finger.press();
  await finger.drag(SHORT_SWIPE_PX);
  expect(translateYOf(shown)).toBe(SHORT_SWIPE_PX);
  vi.setSystemTime(Date.now() + SLOW_SWIPE_MS);
  finger.lift(SHORT_SWIPE_PX);
  await tick();
  expect({
    at: translateYOf(shown),
    motions: shown.getAnimations().length,
  }).toEqual({ at: 0, motions: 0 });
  const going = holdOnceMarked("data-swipe-out", "true");
  finger.press();
  await finger.drag(FAR_SWIPE_PX);
  finger.lift(FAR_SWIPE_PX);
  const { motions } = await going;

  expect(
    motions.map(({ name, ms, from, to }) => ({ name, ms, from, to })),
  ).toEqual([
    {
      name: "opacity",
      ms: REDUCED_FADE_MS,
      from: { opacity: "1" },
      to: { opacity: "0" },
    },
  ]);
  expect(translateYOf(shown)).toBe(FAR_SWIPE_PX);
});

for (const [still, marks] of [
  ["Android's Remove animations", { systemMotion: "removed" }],
  ["Sheets and menus turned off", { still: "sheets" }],
] as const) {
  test(`brings snackbars in and takes them away at once with ${still}, the next still after the one before has gone`, async () => {
    Object.assign(document.documentElement.dataset, marks);
    const notices = await renderOn("android");
    notices.show(STAYS);
    notices.show(plain("Ready"));
    await expect.element(toastSaying(STAYS.title)).toBeVisible();
    const first = toastElement(STAYS.title);
    expect(first.getAnimations()).toEqual([]);

    notices.withdraw(STAYS);
    await expect.element(toastSaying("Ready")).toBeVisible();

    expect({
      leaving: first.getAnimations().length,
      entering: toastElement("Ready").getAnimations().length,
      oldOpacity: getComputedStyle(first).opacity,
    }).toEqual({ leaving: 0, entering: 0, oldOpacity: "0" });
  });

  test(`lets a tap reach what lies beneath a snackbar gone at once with ${still}`, async () => {
    Object.assign(document.documentElement.dataset, marks);
    const notices = await renderOn("android");
    notices.show(STAYS);
    await expect.element(toastSaying(STAYS.title)).toBeVisible();
    const box = toastElement(STAYS.title).getBoundingClientRect();
    const beneath = placeBeneath(box);

    notices.withdraw(STAYS);
    await expect
      .element(toastSaying(STAYS.title))
      .toHaveAttribute("data-removed", "true");

    expect(hitAtMiddleOf(box)).toBe(beneath);
  });

  test(`sends a swiped snackbar away at once with ${still}`, async () => {
    Object.assign(document.documentElement.dataset, marks);
    const notices = await renderOn("android");
    notices.show(STAYS);
    await expect.element(toastSaying(STAYS.title)).toBeVisible();
    const shown = toastElement(STAYS.title);
    const finger = fingerOn(shown);
    const going = holdOnceMarked("data-swipe-out", "true");

    finger.press();
    await finger.drag(FAR_SWIPE_PX);
    finger.lift(FAR_SWIPE_PX);
    const { motions } = await going;

    expect(motions).toEqual([]);
  });
}

for (const [where, platform, size] of [
  ["an Android tablet", "android", TABLET],
  ["an iPhone", "ios", PHONE],
  ["a Linux window", "linux", PHONE],
] as const) {
  test(`keeps the toast library's own 400 ms ease on ${where}`, async () => {
    await page.viewport(size.width, size.height);
    const notices = await renderOn(platform);
    const entering = holdOnceMarked("data-mounted", "true");

    notices.show(plain("Ready"));
    const { motions } = await entering;

    expect(motions.map(({ name, ms, ease }) => ({ name, ms, ease }))).toEqual(
      expect.arrayContaining([
        { name: "opacity", ms: SONNER_MS, ease: "ease" },
        { name: "transform", ms: SONNER_MS, ease: "ease" },
      ]),
    );
  });
}

test("brings the next toast in on an Android tablet while the one before is still going, as it always has", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  const notices = await renderOn("android");
  await shownAndSettled(notices, STAYS);
  notices.show(plain("Ready"));
  const leaving = holdOnceMarked("data-removed", "true");

  notices.withdraw(STAYS);
  await leaving;
  await tick();

  expect({
    next: toastSaying("Ready").elements().length,
    going: toastSaying(STAYS.title).elements().length,
  }).toEqual({ next: 1, going: 1 });
});
