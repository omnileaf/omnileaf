import { untrack } from "svelte";

const CONTROLS = "a[href], button, input, [role], [tabindex]";
const FRAMES_TO_DRAW = 10;

interface NotedControl {
  readonly element: Element;
  readonly role: string;
  readonly name: string;
}

function roleOf(element: Element): string {
  return element.getAttribute("role") ?? element.localName;
}

function nameOf(element: Element): string {
  return element.getAttribute("aria-label") ?? element.textContent.trim();
}

function controlInFocus(): NotedControl | undefined {
  const element = document.activeElement;
  return element === null || element === document.body
    ? undefined
    : { element, role: roleOf(element), name: nameOf(element) };
}

function drawnAgain({ role, name }: NotedControl): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(CONTROLS)].find(
    (control) =>
      roleOf(control) === role &&
      nameOf(control) === name &&
      control.closest("[inert]") === null &&
      control.checkVisibility(),
  );
}

/** Puts the focus back on the control of the same kind and name when a change draws the page anew under it. */
export function keepFocusThrough(change: () => unknown): void {
  let drawn = untrack(change);
  let frame: number | undefined;

  function refocus(control: NotedControl, framesLeft: number): void {
    frame = requestAnimationFrame(() => {
      if (
        control.element.isConnected ||
        document.activeElement !== document.body
      ) {
        return;
      }
      const again = drawnAgain(control);
      if (again !== undefined) {
        again.focus({ preventScroll: true });
      } else if (framesLeft > 0) {
        refocus(control, framesLeft - 1);
      }
    });
  }

  $effect.pre(() => {
    const next = change();
    if (next === drawn) {
      return;
    }
    drawn = next;
    const control = controlInFocus();
    if (control !== undefined) {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
      refocus(control, FRAMES_TO_DRAW);
    }
  });
  $effect(() => () => {
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
  });
}
