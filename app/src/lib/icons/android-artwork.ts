import { announceInterfaceError } from "#lib/crash-report/interface-errors.ts";
import type { Platform } from "#lib/ipc/bindings.ts";

export const ARTWORK_WAIT_MS = 1000;

function waitAtMost(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Loads the stylesheet that inlines every Android glyph's artwork before the first page, waiting no longer than its bound: a failure is reported and a late sheet still applies when it arrives, so the app always starts. */
export async function loadAndroidArtwork(
  platform: Platform,
  load: () => Promise<unknown> = () =>
    import("./material-symbols/android-icons.css"),
  report: (error: unknown) => void = (error) => {
    announceInterfaceError(window, error);
  },
): Promise<void> {
  if (platform !== "android") {
    return;
  }
  const loading = load().then(
    () => undefined,
    (error: unknown) => {
      report(error);
    },
  );
  await Promise.race([loading, waitAtMost(ARTWORK_WAIT_MS)]);
}
