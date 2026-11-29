import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

export const DOCKED_BAR_TOAST_ROOM = "--docked-bar-toast-room";
export const NAVIGATION_TOAST_ROOM = "--navigation-toast-room";

export function makesToastRoom(property: string): Attachment<HTMLElement> {
  return (element) => {
    const root = document.documentElement;
    const measure = (): void => {
      const box = element.getBoundingClientRect();
      const room = box.height === 0 ? 0 : window.innerHeight - box.top;
      root.style.setProperty(property, `${String(room)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const stopListening = on(window, "resize", measure);
    return () => {
      observer.disconnect();
      stopListening();
      root.style.removeProperty(property);
    };
  };
}
