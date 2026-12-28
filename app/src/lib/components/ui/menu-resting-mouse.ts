import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

/** WebKit reports a move, 100 ms late, of a mouse that is at rest over a menu that scrolls, and the menu library would then take focus back from the arrow keys. */
export const ignoresRestingMouse: Attachment<HTMLElement> = (menu) => {
  let last: { readonly x: number; readonly y: number } | undefined;
  return on(
    menu,
    "pointermove",
    (event) => {
      const isAtRest =
        last === undefined
          ? event.movementX === 0 && event.movementY === 0
          : event.clientX === last.x && event.clientY === last.y;
      if (isAtRest) {
        event.preventDefault();
      }
      last = { x: event.clientX, y: event.clientY };
    },
    { capture: true },
  );
};
