const MOVING_SURFACES =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const CONTROLS =
  'a[href], button, input, label, select, summary, textarea, [role="button"], [role="checkbox"], [role="link"], [role^="menuitem"], [role="option"], [role="radio"], [role="slider"], [role="switch"], [role="tab"]';

interface Press {
  readonly control: Element | null;
  readonly places: ReadonlyMap<Element, DOMRect>;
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

/** A tap with no finger behind it, as a screen reader or a key makes one, counts no presses. */
function isMadeByFinger(click: MouseEvent): boolean {
  return (
    click.detail > 0 &&
    (!(click instanceof PointerEvent) || click.pointerType === "touch")
  );
}

/** The browser gives a tap to whatever is under the finger as it lifts, so a sheet or menu that moves meanwhile would have a control chosen that nobody touched. */
export function dropSlidTaps(root: Document): () => void {
  let press: Press | undefined;

  function pressed(event: PointerEvent): void {
    if (!event.isPrimary) {
      return;
    }
    press =
      event.pointerType === "touch"
        ? {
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

  function forget(): void {
    press = undefined;
  }

  function clicked(event: MouseEvent): void {
    const began = press;
    if (began === undefined || !isMadeByFinger(event)) {
      return;
    }
    forget();
    const control = controlAt(event.target);
    const surface = control?.closest(MOVING_SURFACES);
    if (
      control !== began.control &&
      surface !== null &&
      surface !== undefined &&
      hasMoved(surface, began)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  const watching = { capture: true, passive: true };
  root.addEventListener("pointerdown", pressed, watching);
  root.addEventListener("pointercancel", forget, watching);
  root.addEventListener("keydown", forget, watching);
  root.addEventListener("click", clicked, { capture: true });
  return () => {
    root.removeEventListener("pointerdown", pressed, watching);
    root.removeEventListener("pointercancel", forget, watching);
    root.removeEventListener("keydown", forget, watching);
    root.removeEventListener("click", clicked, { capture: true });
  };
}
