import { on } from "svelte/events";

/** Notes whether a finger was the last to act while a menu is open, past the shield's own mouse press, so its opener takes the focus back without a ring. */
export class MenuTouch {
  isLast = false;

  readonly watches = (menu: HTMLElement): (() => void) => {
    this.isLast = false;
    const page = menu.ownerDocument;
    const stopPresses = on(
      page,
      "pointerdown",
      (event) => {
        if (event.isTrusted) {
          this.isLast = event.pointerType === "touch";
        }
      },
      { capture: true },
    );
    const stopKeys = on(
      page,
      "keydown",
      () => {
        this.isLast = false;
      },
      { capture: true },
    );
    return () => {
      stopPresses();
      stopKeys();
    };
  };
}
