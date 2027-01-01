import type { Page } from "@playwright/test";

/** Covers the foot of the page as an iPhone's keyboard does, which leaves the page its height; WebKit may have scrolled that foot back into view, by as much as `scrolled`, until the page scrolls itself back. */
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
      let offsetTop = top;
      Object.defineProperty(visual, "offsetTop", { get: () => offsetTop });
      window.scrollTo = () => {
        offsetTop = 0;
        visual.dispatchEvent(new Event("scroll"));
      };
      visual.dispatchEvent(new Event("resize"));
    },
    { height: covered, top: scrolled },
  );
}
