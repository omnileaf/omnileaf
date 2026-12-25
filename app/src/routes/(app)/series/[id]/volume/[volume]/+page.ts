import { error } from "@sveltejs/kit";

import { navigating } from "$app/state";
import { commands, type IpcError } from "#lib/ipc/bindings.ts";
import { readerReturnsFor } from "#lib/navigation/reader-returns.ts";
import { type SeriesId, seriesIdIn } from "#lib/series/series-id.ts";
import { SERIES_OVERVIEW } from "#lib/series/series-overview.ts";
import { volumeKey } from "#lib/series/series-return.ts";

import type { PageLoad } from "./$types";

const NOT_FOUND = 404;
const NOT_READ = 500;
const VOLUME_NUMBER = /^\d{1,9}$/u;

function volumeIn(text: string): number | undefined {
  return VOLUME_NUMBER.test(text) ? Number(text) : undefined;
}

function notRead(series: SeriesId, volume: number, failure: IpcError): never {
  reportError(failure);
  error(
    NOT_READ,
    `read volume ${String(volume)} of series ${series}: ${failure.message}`,
  );
}

/** Hands back what the way back from a book has kept, so the page takes the reader's place at once and then reads itself again. */
export const load: PageLoad = async ({ params, depends }) => {
  depends(SERIES_OVERVIEW);
  const series = seriesIdIn(params.id);
  const number = volumeIn(params.volume);
  const missing = `no volume ${params.volume} in series ${params.id}`;
  if (series === undefined || number === undefined) {
    error(NOT_FOUND, missing);
  }
  const left = readerReturnsFor(document).volume.peek(
    navigating.type,
    volumeKey(series, number),
  );
  if (left !== undefined) {
    return { overview: left.overview, volume: left.volume, isKept: true };
  }
  const [overview, volume] = await Promise.all([
    commands.seriesOverview(series),
    commands.seriesVolume(series, number),
  ]);
  if (overview.status === "error" && overview.error.code === "seriesNotFound") {
    error(NOT_FOUND, missing);
  }
  if (overview.status === "error") {
    notRead(series, number, overview.error);
  }
  if (volume.status === "error") {
    notRead(series, number, volume.error);
  }
  if (volume.data === null) {
    error(NOT_FOUND, missing);
  }
  return { overview: overview.data, volume: volume.data, isKept: false };
};
