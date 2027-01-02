const MOVING_SURFACES =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const CONTROLS =
  'a[href], button, input, label, select, summary, textarea, [role="button"], [role="checkbox"], [role="link"], [role^="menuitem"], [role="option"], [role="radio"], [role="slider"], [role="switch"], [role="tab"]';

/** Longer than iOS waits for a second tap before it makes a click of the first. */
export const TAP_COMES_WITHIN_MS = 500;

interface Press {
  readonly pointer: number;
  readonly control: Element | null;
  readonly places: ReadonlyMap<Element, DOMRect>;
  liftedAt?: number;
}

function controlAt(target: EventTarget | null): Element | null {
  const control = target instanceof Element ? target.closest(CONTROLS) : null;
  return control instanceof HTMLLabelElement
    ? (control.control ?? control)
    : control;
}

function hasMoved(surface: Element, press: Press): boolean {
  const before = press.places.get(surface);
  const { x, y, width, height } = surface.getBoundingClientRect();
  return (
    before?.x !== x ||
    before.y !== y ||
    before.width !== width ||
    before.height !== height
  );
}

/** Goes by the press, since WebKit says a finger's click came from a mouse, while a key, a screen reader or code makes one without any detail or long after. */
function isTapOf(press: Press, made: MouseEvent): boolean {
  return (
    made.detail > 0 &&
    press.liftedAt !== undefined &&
    made.timeStamp - press.liftedAt <= TAP_COMES_WITHIN_MS
  );
}

/** A control drawn again under the finger is another element for the same thing, so only one still on the page tells where the finger came down. */
function isAnotherControl(control: Element, press: Press): boolean {
  return control !== press.control && press.control?.isConnected !== false;
}

function isSlid({ target }: MouseEvent, press: Press): boolean {
  const control = controlAt(target);
  const surface = control?.closest(MOVING_SURFACES);
  return (
    control !== null &&
    surface !== null &&
    surface !== undefined &&
    isAnotherControl(control, press) &&
    hasMoved(surface, press)
  );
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
            control: controlAt(event.target),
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
