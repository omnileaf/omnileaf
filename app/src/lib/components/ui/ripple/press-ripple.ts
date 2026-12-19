export const RIPPLE = "ripple";

export const RIPPLE_ROW = `${RIPPLE} android:max-medium:active:transition-none`;

const HOST = `.${RIPPLE}`;
const TURNED_OFF = ':disabled, [aria-disabled="true"], [data-disabled]';
const PRESSING_KEYS = new Set(["Enter", " "]);
const SPREAD = "ripple-spread";
const FADE = "ripple-fade";
const PLACE = ["--ripple-x", "--ripple-y", "--ripple-end"] as const;

/** Android's touch slop, 8 dp: a finger that moves further is scrolling or swiping, not pressing. */
const TOUCH_SLOP_PX = 8;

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

function animationOf(
  host: HTMLElement,
  name: string,
): CSSAnimation | undefined {
  return host
    .getAnimations()
    .find(
      (animation): animation is CSSAnimation =>
        animation instanceof CSSAnimation && animation.animationName === name,
    );
}

function farthestCorner({ x, y }: Point, box: DOMRect): number {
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
  ): void {
    const ripple = nextRipple;
    nextRipple += 1;
    ripples.set(host, ripple);
    host.style.setProperty("--ripple-x", px(at.x));
    host.style.setProperty("--ripple-y", px(at.y));
    host.style.setProperty(
      "--ripple-end",
      px(farthestCorner(at, host.getBoundingClientRect())),
    );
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
      getComputedStyle(host).getPropertyValue("--ripple-radius"),
    );
    fade(host, ripple);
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
    const box = host.getBoundingClientRect();
    start(
      host,
      event.pointerId,
      { x: event.clientX - box.left, y: event.clientY - box.top },
      { x: event.clientX, y: event.clientY },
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
    const box = host.getBoundingClientRect();
    const centre = { x: box.width / 2, y: box.height / 2 };
    start(host, event.key, centre, {
      x: box.left + centre.x,
      y: box.top + centre.y,
    });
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
