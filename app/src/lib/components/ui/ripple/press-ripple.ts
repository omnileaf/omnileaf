import { TOUCH_SLOP_PX } from "../touch-slop.ts";
import { PRESS_ENDS } from "./press-end.ts";

export const RIPPLE = "ripple";

export const RIPPLE_ROW = `${RIPPLE} android:max-medium:active:transition-none`;

export const RIPPLE_IN_SHAPE = "ripple-before";

export const RIPPLE_OVER = "ripple-after";

export const RIPPLE_IN_PART = "ripple-part";

export const RIPPLE_PART = "data-ripple-part";

const HOST = `.${RIPPLE}, .${RIPPLE_IN_SHAPE}, .${RIPPLE_OVER}, .${RIPPLE_IN_PART}`;
/** bits-ui marks a tooltip's trigger `data-disabled` while the tooltip is off, which says nothing about the control itself. */
const TURNED_OFF =
  ':disabled, [aria-disabled="true"], [data-disabled]:not([data-tooltip-trigger])';
const PRESSING_KEYS = new Set(["Enter", " "]);
const SPREAD = "ripple-spread";
const FADE = "ripple-fade";
const PLACE = ["--ripple-x", "--ripple-y", "--ripple-end"] as const;

type Phase = "spreading" | "held" | "fading";

interface Press {
  readonly host: HTMLElement;
  readonly by: number | string;
  readonly from: Point;
  readonly ripple: number;
  isLifted: boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Shape {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly style: CSSStyleDeclaration;
}

function animationOf(
  host: HTMLElement,
  name: string,
): CSSAnimation | undefined {
  return host
    .getAnimations({ subtree: true })
    .find(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation &&
        animation.effect instanceof KeyframeEffect &&
        animation.effect.target === host &&
        animation.animationName === name,
    );
}

function boxShape(element: Element): Shape {
  const box = element.getBoundingClientRect();
  return {
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
    style: getComputedStyle(element),
  };
}

/** A layer drawn over the content on `::after` sits where its insets put it, which is not always the middle. */
function overShape(host: HTMLElement): Shape {
  const box = host.getBoundingClientRect();
  const style = getComputedStyle(host, "::after");
  return {
    left: box.left + host.clientLeft + Number.parseFloat(style.left),
    top: box.top + host.clientTop + Number.parseFloat(style.top),
    width: Number.parseFloat(style.width),
    height: Number.parseFloat(style.height),
    style,
  };
}

/** The looks that draw their pressed shade on `::before` centre it in the control, so the ripple's shape is that centred box. */
function shapeOf(host: HTMLElement): Shape {
  if (host.classList.contains(RIPPLE_OVER)) {
    return overShape(host);
  }
  const part = host.classList.contains(RIPPLE_IN_PART)
    ? host.querySelector(`[${RIPPLE_PART}]`)
    : null;
  if (part !== null) {
    return boxShape(part);
  }
  if (!host.classList.contains(RIPPLE_IN_SHAPE)) {
    return boxShape(host);
  }
  const box = host.getBoundingClientRect();
  const style = getComputedStyle(host, "::before");
  const width = Number.parseFloat(style.width);
  const height = Number.parseFloat(style.height);
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
    style,
  };
}

function farthestCorner({ x, y }: Point, box: Shape): number {
  const across = Math.max(x, box.width - x);
  const down = Math.max(y, box.height - y);
  return Math.hypot(across, down);
}

function px(length: number): string {
  return `${String(length)}px`;
}

function hostOf(target: EventTarget | null): HTMLElement | undefined {
  if (!(target instanceof Element)) {
    return undefined;
  }
  const host = target.closest(HOST);
  return host instanceof HTMLElement &&
    !host.matches(TURNED_OFF) &&
    host.closest("[inert]") === null
    ? host
    : undefined;
}

export function followPressRipples(root: Document): () => void {
  const ripples = new WeakMap<HTMLElement, number>();
  let nextRipple = 0;
  let press: Press | undefined;

  function isCurrent(host: HTMLElement, ripple: number): boolean {
    return ripples.get(host) === ripple;
  }

  function clear(host: HTMLElement): void {
    ripples.delete(host);
    delete host.dataset.ripple;
    for (const name of PLACE) {
      host.style.removeProperty(name);
    }
    if (host.style.length === 0) {
      host.removeAttribute("style");
    }
  }

  function enter(host: HTMLElement, phase: Phase): void {
    host.dataset.ripple = phase;
  }

  function fade(host: HTMLElement, ripple: number): void {
    enter(host, "fading");
    const fading = animationOf(host, FADE);
    if (fading === undefined) {
      clear(host);
      return;
    }
    fading.finished.then(
      () => {
        if (isCurrent(host, ripple)) {
          clear(host);
        }
      },
      () => {
        letGoIfStopped(host, ripple, "fading");
      },
    );
  }

  function letGoIfStopped(host: HTMLElement, ripple: number, phase: Phase) {
    if (isCurrent(host, ripple) && host.dataset.ripple === phase) {
      if (press?.host === host) {
        press = undefined;
      }
      clear(host);
    }
  }

  function start(
    host: HTMLElement,
    by: number | string,
    at: Point,
    from: Point,
    shape: Shape,
  ): void {
    const ripple = nextRipple;
    nextRipple += 1;
    ripples.set(host, ripple);
    host.style.setProperty("--ripple-x", px(at.x));
    host.style.setProperty("--ripple-y", px(at.y));
    host.style.setProperty("--ripple-end", px(farthestCorner(at, shape)));
    enter(host, "spreading");
    const spreading = animationOf(host, SPREAD);
    if (spreading === undefined) {
      clear(host);
      return;
    }
    const started: Press = { host, by, from, ripple, isLifted: false };
    press = started;
    spreading.finished.then(
      () => {
        if (!isCurrent(host, ripple)) {
          return;
        }
        if (started.isLifted) {
          fade(host, ripple);
        } else {
          enter(host, "held");
        }
      },
      () => {
        letGoIfStopped(host, ripple, "spreading");
      },
    );
  }

  function lift(by: number | string): void {
    if (press?.by !== by) {
      return;
    }
    const { host, ripple } = press;
    press.isLifted = true;
    press = undefined;
    if (isCurrent(host, ripple) && host.dataset.ripple === "held") {
      fade(host, ripple);
    }
  }

  function cancel(): void {
    if (press === undefined) {
      return;
    }
    const { host, ripple } = press;
    press = undefined;
    if (!isCurrent(host, ripple)) {
      return;
    }
    host.style.setProperty(
      "--ripple-end",
      shapeOf(host).style.getPropertyValue("--ripple-radius"),
    );
    fade(host, ripple);
  }

  /** Lets go without a fade, as a fade would have the page's style worked out while the control becomes something else. */
  function ended(): void {
    if (press === undefined) {
      return;
    }
    const { host, ripple } = press;
    press = undefined;
    if (isCurrent(host, ripple)) {
      clear(host);
    }
  }

  function pressed(event: PointerEvent): void {
    if (!event.isPrimary || event.button > 0) {
      return;
    }
    const host = hostOf(event.target);
    if (host === undefined) {
      return;
    }
    cancel();
    const shape = shapeOf(host);
    start(
      host,
      event.pointerId,
      { x: event.clientX - shape.left, y: event.clientY - shape.top },
      { x: event.clientX, y: event.clientY },
      shape,
    );
  }

  function moved(event: PointerEvent): void {
    if (press?.by !== event.pointerId) {
      return;
    }
    const travel = Math.max(
      Math.abs(event.clientX - press.from.x),
      Math.abs(event.clientY - press.from.y),
    );
    if (travel > TOUCH_SLOP_PX) {
      cancel();
    }
  }

  function lifted(event: PointerEvent): void {
    lift(event.pointerId);
  }

  function cancelled(event: PointerEvent): void {
    if (press?.by === event.pointerId) {
      cancel();
    }
  }

  function keyPressed(event: KeyboardEvent): void {
    if (event.repeat || !PRESSING_KEYS.has(event.key)) {
      return;
    }
    const host = hostOf(event.target);
    if (host === undefined || host !== event.target) {
      return;
    }
    cancel();
    const shape = shapeOf(host);
    const centre = { x: shape.width / 2, y: shape.height / 2 };
    start(
      host,
      event.key,
      centre,
      { x: shape.left + centre.x, y: shape.top + centre.y },
      shape,
    );
  }

  function keyLifted(event: KeyboardEvent): void {
    lift(event.key);
  }

  const options = { capture: true, passive: true };
  const listeners = [
    ["pointerdown", pressed],
    ["pointermove", moved],
    ["pointerup", lifted],
    ["pointercancel", cancelled],
    [PRESS_ENDS, ended],
    ["keydown", keyPressed],
    ["keyup", keyLifted],
  ] as const;
  for (const [type, listener] of listeners) {
    root.addEventListener(type, listener as EventListener, options);
  }
  return () => {
    for (const [type, listener] of listeners) {
      root.removeEventListener(type, listener as EventListener, options);
    }
  };
}
