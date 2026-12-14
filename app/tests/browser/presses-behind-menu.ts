import type { Page } from "@playwright/test";

import { OPEN_MENU } from "./open-menu.ts";

const PROBE_STEP_PX = 24;
const MOST_NAMED = 5;
const NAME_LENGTH = 40;
const FLOATING_LAYER = "[data-bits-floating-content-wrapper]";
const MENU_SHIELD = "[data-menu-shield]";

/** Presses a grid of points over the window while a menu is open and names whatever outside the menu would take the press, since an open menu's outside press must only close it. */
export function pressesBehindOpenMenu(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ step, openMenu, floatingLayer, shield, most, nameLength }) => {
      const menus = [...document.querySelectorAll<HTMLElement>(openMenu)]
        .filter((menu) => menu.getBoundingClientRect().width > 0)
        .map((menu) => menu.closest(floatingLayer) ?? menu);
      if (menus.length === 0) {
        return [];
      }
      const reached = new Map<Element, string>();
      for (let y = step / 2; y < window.innerHeight; y += step) {
        for (let x = step / 2; x < window.innerWidth; x += step) {
          const hit = document.elementFromPoint(x, y);
          const isOutside =
            hit !== null &&
            hit !== document.documentElement &&
            hit !== document.body &&
            hit.closest(shield) === null &&
            !menus.some((menu) => menu.contains(hit));
          if (isOutside) {
            const target =
              hit.closest(
                "a[href], button, [role], [data-context-menu-trigger]",
              ) ?? hit;
            const words = (
              target.getAttribute("aria-label") ?? target.textContent
            )
              .trim()
              .slice(0, nameLength);
            reached.set(
              target,
              `${target.tagName.toLowerCase()} "${words}" at ${String(Math.round(x))},${String(Math.round(y))}`,
            );
          }
        }
      }
      return [...reached.values()]
        .slice(0, most)
        .map((place) => `a press behind the open menu reaches ${place}`);
    },
    {
      step: PROBE_STEP_PX,
      openMenu: OPEN_MENU,
      floatingLayer: FLOATING_LAYER,
      shield: MENU_SHIELD,
      most: MOST_NAMED,
      nameLength: NAME_LENGTH,
    },
  );
}
