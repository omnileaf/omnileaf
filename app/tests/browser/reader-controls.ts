import type { Page } from "@playwright/test";

import type { boxOf } from "./fixtures.ts";

type Box = Awaited<ReturnType<typeof boxOf>>;

const CONTROLS =
  "button, a[href], input:not([type=hidden]), select, textarea, [role=checkbox], [role=combobox], [role=menuitem], [role=radio], [role=slider], [role=switch]";
/** The zones that turn the page lie under every other control and reach the screen's edges by design. */
const TURN_ZONES = "[data-tap-zones]";
const NAME_LENGTH = 40;
/** A joined group's buttons share the line between them, and boxes land on part pixels. */
const SHARED_LINE_PX = 1.5;

export interface Control {
  readonly name: string;
  readonly box: Box;
  readonly id: number;
  readonly holders: readonly number[];
}

/** Every control a reader can use, as the part of it that can be seen: the page's own turning zones, controls out of use and controls scrolled out of sight are left out. */
export function controlsShown(page: Page): Promise<Control[]> {
  return page.evaluate(
    ({ controls, zones, nameLength }) => {
      const seenPartOf = (element: Element): DOMRect => {
        let seen = element.getBoundingClientRect();
        const clipTo = (box: DOMRect) => {
          const left = Math.max(seen.left, box.left);
          const top = Math.max(seen.top, box.top);
          seen = new DOMRect(
            left,
            top,
            Math.max(0, Math.min(seen.right, box.right) - left),
            Math.max(0, Math.min(seen.bottom, box.bottom) - top),
          );
        };
        clipTo(new DOMRect(0, 0, innerWidth, innerHeight));
        for (
          let holder = element.parentElement;
          holder !== null && holder !== document.body;
          holder = holder.parentElement
        ) {
          if (getComputedStyle(holder).overflowY !== "visible") {
            clipTo(holder.getBoundingClientRect());
          }
        }
        return seen;
      };
      const inUse = [...document.body.querySelectorAll(controls)].filter(
        (element) =>
          element.checkVisibility({ visibilityProperty: true }) &&
          getComputedStyle(element).pointerEvents !== "none" &&
          element.closest(`[inert], [aria-hidden=true], ${zones}`) === null,
      );
      return inUse.flatMap((element, id) => {
        const { x, y, width, height } = seenPartOf(element);
        if (width <= 1 || height <= 1) {
          return [];
        }
        const name = element.getAttribute("aria-label") ?? element.textContent;
        return [
          {
            id,
            name: name.trim().slice(0, nameLength),
            box: { x, y, width, height },
            holders: inUse.flatMap((other, index) =>
              other !== element && other.contains(element) ? [index] : [],
            ),
          },
        ];
      });
    },
    { controls: CONTROLS, zones: TURN_ZONES, nameLength: NAME_LENGTH },
  );
}

function place({ name, box }: Control): string {
  return `“${name}” (${box.x.toFixed(0)}–${(box.x + box.width).toFixed(0)}, ${box.y.toFixed(0)}–${(box.y + box.height).toFixed(0)})`;
}

function shares(one: Box, other: Box): boolean {
  const across =
    Math.min(one.x + one.width, other.x + other.width) -
    Math.max(one.x, other.x);
  const down =
    Math.min(one.y + one.height, other.y + other.height) -
    Math.max(one.y, other.y);
  return across > SHARED_LINE_PX && down > SHARED_LINE_PX;
}

/** Names each pair of controls that share some of the screen, except a control drawn inside another. */
export function overlappingControls(controls: readonly Control[]): string[] {
  return controls.flatMap((one, index) =>
    controls
      .slice(index + 1)
      .filter(
        (other) =>
          !one.holders.includes(other.id) &&
          !other.holders.includes(one.id) &&
          shares(one.box, other.box),
      )
      .map((other) => `${place(one)} and ${place(other)}`),
  );
}

/** Names each control that reaches into the room the system keeps at the screen's sides. */
export function controlsPastTheSides(
  controls: readonly Control[],
  { left, right, width }: { left: number; right: number; width: number },
): string[] {
  return controls
    .filter(
      ({ box }) =>
        box.x < left - SHARED_LINE_PX ||
        box.x + box.width > width - right + SHARED_LINE_PX,
    )
    .map(place);
}
