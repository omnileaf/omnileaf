import { onTestFinished } from "vitest";

import { androidSetting } from "./android-settings.ts";

const TURNED_BY_HAND = "0";
const TURNED_TO = { upright: "0", sideways: "1" } as const;

const turnsWithThePhone = androidSetting("system", "accelerometer_rotation");
const turnedTo = androidSetting("system", "user_rotation");

/** Leaves turning the phone to the running test, and gives it back as it was once the test ends. */
export async function turnByHand(): Promise<
  (way: keyof typeof TURNED_TO) => Promise<void>
> {
  const turnsBefore = await turnsWithThePhone.read();
  const turnedBefore = await turnedTo.read();
  onTestFinished(async () => {
    await turnedTo.restore(turnedBefore);
    await turnsWithThePhone.restore(turnsBefore);
  });
  await turnsWithThePhone.put(TURNED_BY_HAND);
  return (way) => turnedTo.put(TURNED_TO[way]);
}
