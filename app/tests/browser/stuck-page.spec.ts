import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { watchForAStuckPage } from "./stuck-page.ts";

const PAUSE_MS = 200;

test.skip(({ browserName }) => browserName !== "chromium", "needs CDP");

async function getStuckIn(page: Page, script: string): Promise<void> {
  await page.evaluate((code) => {
    const element = document.createElement("script");
    element.textContent = code;
    document.head.append(element);
  }, script);
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
}

test("names nothing for a page that answers", async ({ page }) => {
  const explain = await watchForAStuckPage(page);
  await page.goto("about:blank");

  expect(await explain()).toBeUndefined();
});

test("names the function a page is stuck in, with the code around it", async ({
  page,
}) => {
  const explain = await watchForAStuckPage(page);
  await page.goto("about:blank");
  await getStuckIn(
    page,
    "function neverDone() { while (true) { performance.now(); } } setTimeout(function begin() { neverDone(); });",
  );

  const stuck = await explain();

  expect(stuck).toContain("stuck in JavaScript");
  expect(stuck).toContain("neverDone");
  expect(stuck).toContain("begin");
  expect(stuck).toContain("performance.now()");
});

test("names the function that keeps answering its own promises", async ({
  page,
}) => {
  const explain = await watchForAStuckPage(page);
  await page.goto("about:blank");
  await getStuckIn(
    page,
    "async function askAgain() { for (;;) { await Promise.resolve(); } } setTimeout(askAgain);",
  );

  expect(await explain()).toContain("askAgain");
});

test("says that a page is stuck outside JavaScript, and whether it is working or waiting", async ({
  page,
  browser,
}) => {
  test.skip(process.platform === "win32", "Windows stops no process this way");
  const explain = await watchForAStuckPage(page);
  await page.goto("about:blank");
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const renderers = processInfo.filter(({ type }) => type === "renderer");
  for (const { id } of renderers) {
    process.kill(id, "SIGSTOP");
  }

  try {
    const stuck = await explain();

    expect(stuck).toContain("stuck outside JavaScript");
    expect(stuck).toContain("used 0 ms of 1000 ms");
  } finally {
    for (const { id } of renderers) {
      process.kill(id, "SIGCONT");
    }
  }
});
