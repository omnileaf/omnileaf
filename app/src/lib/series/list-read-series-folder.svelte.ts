import { commands, type SeriesBook } from "#lib/ipc/bindings.ts";

interface ReadSeries {
  readonly upNext: SeriesBook | null;
  readonly firstShown: SeriesBook | undefined;
}

function leaveUnlisted(cause: unknown): void {
  console.warn("Could not list the folder of a series read to its end.", cause);
}

/** Lists the folder of a series with nothing left for Continue to make ready, again after each change to the library, since a rescan forgets what was listed. */
export function listReadSeriesFolder(
  series: () => ReadSeries | undefined,
): void {
  const book = $derived.by(() => {
    const shown = series();
    return shown !== undefined &&
      (shown.upNext === null || shown.upNext.reading.state === "read") &&
      shown.firstShown?.file.kind === "present"
      ? shown.firstShown
      : undefined;
  });

  $effect(() => {
    if (book !== undefined) {
      commands.listBookFolder(book.id).catch(leaveUnlisted);
    }
  });
}
