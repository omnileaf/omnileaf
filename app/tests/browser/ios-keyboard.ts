import type { Page } from "@playwright/test";

/** Covers the foot of the page as an iPhone's keyboard does, which leaves the page its height. */
export async function showKeyboard(page: Page, covered: number): Promise<void> {
  await page.evaluate((height) => {
    const visual = window.visualViewport;
    if (visual === null) {
      throw new Error("no visual viewport to show the keyboard in");
    }
    Object.defineProperty(visual, "height", {
      value: document.documentElement.clientHeight - height,
    });
    visual.dispatchEvent(new Event("resize"));
  }, covered);
}
