import type { Page } from "@playwright/test";

/** How far a phone's camera reaches into the screen of a phone on its side. */
export const CAMERA = 68;
export const SYSTEM_BAR = 24;

export interface Sides {
  readonly left: number;
  readonly right: number;
}

export const CAMERA_SIDES: readonly Sides[] = [
  { left: CAMERA, right: 0 },
  { left: 0, right: CAMERA },
];

export async function keepClearOf(page: Page, sides: Sides): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { top: SYSTEM_BAR, bottom: SYSTEM_BAR, ...sides },
  });
}

/** The room the page is told to keep at its sides, read from the page so a check never passes for want of it. */
export function sidesKept(page: Page): Promise<Sides> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.paddingLeft = "env(safe-area-inset-left)";
    probe.style.paddingRight = "env(safe-area-inset-right)";
    document.body.append(probe);
    const { paddingLeft, paddingRight } = getComputedStyle(probe);
    probe.remove();
    return {
      left: Number.parseFloat(paddingLeft),
      right: Number.parseFloat(paddingRight),
    };
  });
}
