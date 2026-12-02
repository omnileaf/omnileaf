import type { Page } from "@playwright/test";

import { RESIZE_LOOP_NOTICE } from "../../src/lib/crash-report/interface-errors.ts";

export const PAGE_ERROR_BINDING = "hearPageError";

export async function listenForPageErrors(
  page: Page,
): Promise<() => Promise<string[]>> {
  const heard: string[] = [];
  await page.exposeFunction(PAGE_ERROR_BINDING, (message: string) => {
    heard.push(message);
  });
  await page.addInitScript(
    ({ binding, noticeSource }) => {
      const notice = new RegExp(noticeSource, "u");
      const hear = Reflect.get(window, binding) as (message: string) => void;
      window.addEventListener("error", (event) => {
        const nothingThrown = event.error === undefined || event.error === null;
        if (!(nothingThrown && notice.test(event.message))) {
          hear(event.message);
        }
      });
      window.addEventListener("unhandledrejection", (event) => {
        hear(String(event.reason));
      });
      window.addEventListener("omnileaf:interface-error", (event) => {
        hear(String(event instanceof CustomEvent ? event.detail : event));
      });
    },
    { binding: PAGE_ERROR_BINDING, noticeSource: RESIZE_LOOP_NOTICE.source },
  );
  return async () => {
    await page.evaluate(() => undefined);
    return [...heard];
  };
}
