import { adbShell } from "./android-settings.ts";
import { pollUntil } from "./webdriver.ts";

const SYSTEM_TIMEOUT_MS = 30_000;
/** Android's name for the one window that holds both the notifications and the quick settings. */
const PANEL_WINDOW = "NotificationShade";
const SYSTEM_UI = "com.android.systemui/.SystemUIService";
const PANEL_PART = "NotificationPanelViewController";

/** Android keeps the window on the screen, over whatever has the focus, until the panel has finished closing. */
export function isPanelGone(window: string): boolean {
  return /\bisOnScreen=false\b/u.test(window);
}

/** The window has the focus before any of the panel has moved into view, so only the system UI's own measure tells when it is open. */
export function isPanelOpen(systemUi: string): boolean {
  return /\bmExpandedFraction=1\.0\b/u.test(systemUi);
}

export async function openPanel(
  panel: "notifications" | "settings",
): Promise<void> {
  await adbShell("cmd", "statusbar", `expand-${panel}`);
  await pollUntil(
    async () =>
      isPanelOpen(
        await adbShell("dumpsys", "activity", "service", SYSTEM_UI, PANEL_PART),
      )
        ? true
        : undefined,
    SYSTEM_TIMEOUT_MS,
    `the panel of ${panel} open`,
  );
}

export async function waitUntilPanelGone(): Promise<void> {
  await pollUntil(
    async () =>
      isPanelGone(await adbShell("dumpsys", "window", PANEL_WINDOW))
        ? true
        : undefined,
    SYSTEM_TIMEOUT_MS,
    "the panel gone from the screen",
  );
}
