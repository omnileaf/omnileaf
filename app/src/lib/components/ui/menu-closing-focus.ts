import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

/** The menu library focuses the item under a moving mouse even while a closed menu plays its exit, which would take focus back from wherever closing it sent it. */
export const leavesFocusOnceClosed: Attachment<HTMLElement> = (menu) =>
  on(
    menu,
    "pointermove",
    (event) => {
      if (menu.dataset.state === "closed") {
        event.preventDefault();
      }
    },
    { capture: true },
  );
