import type { Page } from "@playwright/test";

/** Covers the foot of the page as an iPhone's keyboard does, which leaves the page its height; WebKit may have scrolled that foot back into view, by as much as `scrolled`. */
export async function showKeyboard(
  page: Page,
  covered: number,
  scrolled = 0,
): Promise<void> {
  await page.evaluate(
    ({ height, top }) => {
      const visual = window.visualViewport;
      if (visual === null) {
        throw new Error("no visual viewport to show the keyboard in");
      }
      Object.defineProperty(visual, "height", {
        value: document.documentElement.clientHeight - height,
      });
      Object.defineProperty(visual, "offsetTop", { value: top });
      visual.dispatchEvent(new Event("resize"));
    },
    { height: covered, top: scrolled },
  );
}
