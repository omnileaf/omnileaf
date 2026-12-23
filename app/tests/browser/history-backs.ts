import type { JSHandle, Page } from "@playwright/test";

/** Counts the steps back the app asks for, which a second one would take past the page behind the reader. */
export async function countHistoryBacks(
  page: Page,
): Promise<JSHandle<{ count: number }>> {
  return page.evaluateHandle(() => {
    const backs = { count: 0 };
    const goBack = history.back.bind(history);
    history.back = () => {
      backs.count += 1;
      goBack();
    };
    return backs;
  });
}

/** Counts the presses of a key or mouse button the app leaves to the webview, which may go back on them by itself. */
export async function countPressesLeftToTheWebview(
  page: Page,
): Promise<JSHandle<{ count: number }>> {
  return page.evaluateHandle(() => {
    const left = { count: 0 };
    const countUnlessPrevented = (event: Event): void => {
      setTimeout(() => {
        left.count += event.defaultPrevented ? 0 : 1;
      }, 0);
    };
    addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Alt" && event.key !== "Meta") {
          countUnlessPrevented(event);
        }
      },
      { capture: true },
    );
    addEventListener("mouseup", countUnlessPrevented, { capture: true });
    return left;
  });
}
