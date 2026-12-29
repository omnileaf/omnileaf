import { onTestFinished } from "vitest";

import { androidSetting } from "./android-settings.ts";

const TURNED_BY_HAND = "0";
const TURNED_TO = { upright: "0", sideways: "1" } as const;

const turnsWithThePhone = androidSetting("system", "accelerometer_rotation");
const rotation = androidSetting("system", "user_rotation");

export type Way = keyof typeof TURNED_TO;

/** Asks the page whether it is drawn for the way the phone is held, which the keyboard under it does not change. */
export function turnedTo(way: Way): string {
  return `return (innerWidth > Math.min(screen.width, screen.height)) === ${String(way === "sideways")};`;
}

/** Leaves turning the phone to the running test, and gives it back as it was once the test ends. */
export async function turnByHand(): Promise<(way: Way) => Promise<void>> {
  const turnsBefore = await turnsWithThePhone.read();
  const turnedBefore = await rotation.read();
  onTestFinished(async () => {
    await rotation.restore(turnedBefore);
    await turnsWithThePhone.restore(turnsBefore);
  });
  await turnsWithThePhone.put(TURNED_BY_HAND);
  return (way) => rotation.put(TURNED_TO[way]);
}
