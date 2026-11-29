import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";

export const DOCKED_BAR_TOAST_ROOM = "--docked-bar-toast-room";
export const NAVIGATION_TOAST_ROOM = "--navigation-toast-room";

const dockedRooms = new Map<HTMLElement, number>();

function roomUnder(element: HTMLElement): number {
  const box = element.getBoundingClientRect();
  return box.height === 0 ? 0 : window.innerHeight - box.top;
}

function watchRoom(element: HTMLElement, measure: () => void): () => void {
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  const stopListening = on(window, "resize", measure);
  return () => {
    observer.disconnect();
    stopListening();
  };
}

function giveDockedRoom(): void {
  const root = document.documentElement;
  if (dockedRooms.size === 0) {
    root.style.removeProperty(DOCKED_BAR_TOAST_ROOM);
    return;
  }
  const room = Math.max(...dockedRooms.values());
  root.style.setProperty(DOCKED_BAR_TOAST_ROOM, `${String(room)}px`);
}

export const docksAtTheBottom: Attachment<HTMLElement> = (element) => {
  const stopWatching = watchRoom(element, () => {
    dockedRooms.set(element, roomUnder(element));
    giveDockedRoom();
  });
  return () => {
    stopWatching();
    dockedRooms.delete(element);
    giveDockedRoom();
  };
};

export function makesToastRoom(property: string): Attachment<HTMLElement> {
  return (element) => {
    const root = document.documentElement;
    const stopWatching = watchRoom(element, () => {
      root.style.setProperty(property, `${String(roomUnder(element))}px`);
    });
    return () => {
      stopWatching();
      root.style.removeProperty(property);
    };
  };
}
