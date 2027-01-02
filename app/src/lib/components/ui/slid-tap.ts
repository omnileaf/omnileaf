const MOVING_SURFACES =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const CONTROLS =
  'a[href], button, input, label, select, summary, textarea, [role="button"], [role="checkbox"], [role="link"], [role^="menuitem"], [role="option"], [role="radio"], [role="slider"], [role="switch"], [role="tab"]';

/** Longer than iOS waits for a second tap before it makes a click of the first. */
export const TAP_COMES_WITHIN_MS = 500;

interface Press {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly control: Element | null;
  readonly places: ReadonlyMap<Element, DOMRect>;
  liftedAt?: number;
}

function touchedAt(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest(CONTROLS) : null;
}

/** What a touched part sets off, which for a label is the control it names. */
function controlOf(touched: Element | null): Element | null {
  return touched instanceof HTMLLabelElement
    ? (touched.control ?? touched)
    : touched;
}

/** Goes by the press, since WebKit says a finger's click came from a mouse, while a key, a screen reader or code makes one without any detail or long after. */
function isTapOf(press: Press, made: MouseEvent): boolean {
  return (
    made.detail > 0 &&
    press.liftedAt !== undefined &&
    made.timeStamp - press.liftedAt <= TAP_COMES_WITHIN_MS
  );
}

function hasMoved(before: DOMRect | undefined, now: DOMRect): boolean {
  return (
    before?.x !== now.x ||
    before.y !== now.y ||
    before.width !== now.width ||
    before.height !== now.height
  );
}

/** A part keeps its place in a sheet or menu that moves, so how far that went since the press tells where the part stood then. */
function stoodUnder(
  touched: Element,
  { x, y }: Press,
  before: DOMRect,
  now: DOMRect,
): boolean {
  const { left, right, top, bottom } = touched.getBoundingClientRect();
  const thenX = x + now.x - before.x;
  const thenY = y + now.y - before.y;
  return thenX >= left && thenX <= right && thenY >= top && thenY <= bottom;
}

/** Losing a tap is worse than taking one too many, so a press on no control counts against the tap only if the control certainly stood elsewhere, and one on a control drawn again since never does. */
function beganElsewhere(
  touched: Element,
  press: Press,
  before: DOMRect | undefined,
  now: DOMRect,
): boolean {
  if (press.control !== null) {
    return press.control !== controlOf(touched) && press.control.isConnected;
  }
  return before !== undefined && !stoodUnder(touched, press, before, now);
}

function isSlid({ target }: MouseEvent, press: Press): boolean {
  const touched = touchedAt(target);
  const surface = touched?.closest(MOVING_SURFACES) ?? null;
  if (touched === null || surface === null) {
    return false;
  }
  const before = press.places.get(surface);
  const now = surface.getBoundingClientRect();
  return hasMoved(before, now) && beganElsewhere(touched, press, before, now);
}

/** The browser gives a tap to whatever is under the finger as it lifts, so a sheet or menu that moves meanwhile would have a control chosen that nobody touched; the layer under a press on the veil still hears the refused tap, or it would take a later one for it and close. */
export function dropSlidTaps(root: Document): () => void {
  let press: Press | undefined;

  function pressed(event: PointerEvent): void {
    if (!event.isPrimary) {
      return;
    }
    press =
      event.pointerType === "touch"
        ? {
            pointer: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            control: controlOf(touchedAt(event.target)),
            places: new Map(
              [...root.querySelectorAll(MOVING_SURFACES)].map((surface) => [
                surface,
                surface.getBoundingClientRect(),
              ]),
            ),
          }
        : undefined;
  }

  function lifted(event: PointerEvent): void {
    if (press?.pointer === event.pointerId) {
      press.liftedAt = event.timeStamp;
    }
  }

  function forget(): void {
    press = undefined;
  }

  /** The browser gives a field its focus, and a phone its keyboard, on the mouse press it makes up before the click. */
  function aboutToClick(event: MouseEvent): void {
    if (press !== undefined && isTapOf(press, event) && isSlid(event, press)) {
      event.preventDefault();
    }
  }

  function clicked(event: MouseEvent): void {
    const began = press;
    if (began === undefined || !isTapOf(began, event)) {
      return;
    }
    forget();
    if (isSlid(event, began)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const watching = { capture: true, passive: true };
  root.addEventListener("pointerdown", pressed, watching);
  root.addEventListener("pointerup", lifted, watching);
  root.addEventListener("pointercancel", forget, watching);
  root.addEventListener("keydown", forget, watching);
  root.addEventListener("mousedown", aboutToClick, { capture: true });
  root.addEventListener("click", clicked, { capture: true });
  return () => {
    root.removeEventListener("pointerdown", pressed, watching);
    root.removeEventListener("pointerup", lifted, watching);
    root.removeEventListener("pointercancel", forget, watching);
    root.removeEventListener("keydown", forget, watching);
    root.removeEventListener("mousedown", aboutToClick, { capture: true });
    root.removeEventListener("click", clicked, { capture: true });
  };
}
