import { adbShell } from "./android-settings.ts";
import type { Session } from "./webdriver.ts";

const SIDEWAYS_TABLET = { size: "1280x800", density: "160" } as const;
const IS_AS_WIDE_AS_THE_TABLET = "return window.innerWidth === 1280;";

async function overrideOf(
  setting: keyof typeof SIDEWAYS_TABLET,
): Promise<string> {
  const shown = await adbShell("wm", setting);
  return new RegExp(`Override ${setting}: (\\S+)`).exec(shown)?.[1] ?? "reset";
}

/** Gives the emulator a sideways tablet's screen for as long as a test needs one. */
export async function onATabletScreen<Result>(
  session: Session,
  run: () => Promise<Result>,
): Promise<Result> {
  const size = await overrideOf("size");
  const density = await overrideOf("density");
  try {
    await adbShell("wm", "density", SIDEWAYS_TABLET.density);
    await adbShell("wm", "size", SIDEWAYS_TABLET.size);
    await session.waitUntil(IS_AS_WIDE_AS_THE_TABLET, "a tablet's screen");
    return await run();
  } finally {
    await adbShell("wm", "size", size);
    await adbShell("wm", "density", density);
  }
}
