import type { FinishedTest } from "./failed-screen.ts";

type Look = (failed: FinishedTest) => Promise<void>;

let look: Look | undefined;

/** A platform's set-up hands its step in here, so the shared session imports nothing that could run a command on a phone. */
export function lookFirstAtFailures(platformLook: Look): void {
  look = platformLook;
}

export async function takeFirstLook(failed: FinishedTest): Promise<void> {
  await look?.(failed);
}
