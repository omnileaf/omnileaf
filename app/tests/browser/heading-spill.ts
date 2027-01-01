import type { Locator } from "@playwright/test";

/** How far a page heading's parts reach past its end, measured with the buttons' unseen touch targets taken away, since those may pass it. */
export function headingSpill(heading: Locator): Promise<number> {
  return heading.evaluate((header) => {
    const untargeted = document.createElement("style");
    untargeted.textContent =
      "main header > :last-child *::before { content: none !important; }";
    document.head.append(untargeted);
    try {
      return header.scrollWidth - header.clientWidth;
    } finally {
      untargeted.remove();
    }
  });
}
