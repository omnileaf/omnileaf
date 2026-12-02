import type { Page } from "@playwright/test";

const RESIZE_LOOP_NOTICE = /^ResizeObserver loop/u;

interface HeardErrors {
  heardErrors?: string[];
}

/** Browsers raise a ResizeObserver loop notice as a window error although nothing was thrown, and the app's own error listener ignores it. */
export async function listenForPageErrors(
  page: Page,
): Promise<() => Promise<string[]>> {
  await page.addInitScript((noticeSource) => {
    const notice = new RegExp(noticeSource, "u");
    const heard: string[] = [];
    (window as Window & HeardErrors).heardErrors = heard;
    window.addEventListener("error", (event) => {
      const nothingThrown = event.error === undefined || event.error === null;
      if (!(nothingThrown && notice.test(event.message))) {
        heard.push(event.message);
      }
    });
    window.addEventListener("unhandledrejection", (event) => {
      heard.push(String(event.reason));
    });
    window.addEventListener("omnileaf:interface-error", (event) => {
      heard.push(String(event instanceof CustomEvent ? event.detail : event));
    });
  }, RESIZE_LOOP_NOTICE.source);
  return () =>
    page.evaluate(() => (window as Window & HeardErrors).heardErrors ?? []);
}
