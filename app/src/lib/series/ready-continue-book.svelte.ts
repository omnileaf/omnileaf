import { onNavigate } from "$app/navigation";
import { commands, type SeriesBook } from "#lib/ipc/bindings.ts";
import { nextBookGeneration } from "#lib/reader/next-book-generation.ts";
import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";

function leaveUnready(cause: unknown): void {
  console.warn("Could not make the book Continue opens ready.", cause);
}

/** Leaves the ready book in place on the way to the reader, since opening a book takes or drops it. */
export function readyContinueBook(book: () => SeriesBook | undefined): void {
  let isOpeningABook = false;

  onNavigate(({ to, shallow }) => {
    isOpeningABook = !shallow && to?.route.id === READER_ROUTE_ID;
  });

  $effect(() => {
    const next = book();
    if (next?.file.kind !== "present") {
      return undefined;
    }
    const generation = nextBookGeneration();
    commands
      .readyBook(next.id, "whole", "seriesShown", generation)
      .catch(leaveUnready);
    return () => {
      if (!isOpeningABook) {
        commands.dropReadyBook(generation).catch(leaveUnready);
      }
    };
  });
}
