import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { Platform } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { screenshotModeTurned } from "../../../tests/components/screenshot-mode";
import WithAppContext from "../../../tests/components/WithAppContext.svelte";
import ReadingSettingsHarness from "./ReadingSettingsHarness.svelte";

const SheetWithAppContext = WithAppContext<{ platform: Platform }>;

const PHONE = { width: 400, height: 800 };
const SIDE_PADDING = "16px";

async function openSheet(platform: Platform): Promise<void> {
  document.body.replaceChildren();
  followCorePlatform(platform);
  document.documentElement.dataset.theme = "light";
  await page.viewport(PHONE.width, PHONE.height);
  await render(SheetWithAppContext, {
    screenshotMode: screenshotModeTurned("off"),
    page: ReadingSettingsHarness,
    pageProps: { platform },
  });
}

function title(): HTMLElement {
  const element = page
    .getByRole("heading", { name: "Reading settings" })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no title");
  }
  return element;
}

function scrim(): HTMLElement {
  const element = document.querySelector("[data-dialog-overlay]");
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no backdrop");
  }
  return element;
}

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("heads Android's Reading settings sheet with a 22 title alone and no scrim", async () => {
  await openSheet("android");
  const style = getComputedStyle(title());

  expect(style.fontSize).toBe("22px");
  expect(style.lineHeight).toBe("28px");
  expect(style.fontWeight).toBe("400");
  expect(
    page.getByRole("button", { name: "Done", exact: true }).elements(),
  ).toHaveLength(0);
  expect(title().parentElement?.querySelector("svg, [data-icon]")).toBeNull();
  expect(getComputedStyle(scrim()).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(title().parentElement as Element).paddingLeft).toBe(
    SIDE_PADDING,
  );
});

test("keeps the badge, the Done button and the scrim on the other platforms", async () => {
  await openSheet("linux");

  expect(
    page.getByRole("button", { name: "Done", exact: true }).elements(),
  ).toHaveLength(1);
  expect(title().parentElement?.querySelector("svg")).not.toBeNull();
  expect(getComputedStyle(scrim()).backgroundColor).not.toBe(
    "rgba(0, 0, 0, 0)",
  );
});

const TITLE_BELOW_SHEET_TOP = 48;
const LIST_BELOW_TITLE = 8;
const PREVIEW_HEIGHT_SHARE = 628 / 844;
const FULLY_OPEN_TOP = 88;
const SHORT_WINDOW = 200;

function dialog(): HTMLElement {
  const element = page
    .getByRole("dialog", { name: "Reading settings" })
    .element();
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no dialog");
  }
  return element;
}

function list(): HTMLElement {
  const element = title().parentElement?.nextElementSibling;
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no list under its title");
  }
  return element;
}

test("heads Android's sheet 48px below its top and starts the list 8px under the title", async () => {
  await openSheet("android");

  const sheetTop = dialog().getBoundingClientRect().top;
  const heading = title().getBoundingClientRect();

  expect(heading.top - sheetTop).toBeCloseTo(TITLE_BELOW_SHEET_TOP, 0);
  expect(list().getBoundingClientRect().top - heading.bottom).toBeCloseTo(
    LIST_BELOW_TITLE,
    0,
  );
});

test("opens Android's sheet partly over the page and expands to 24px below the reader's top bar", async () => {
  await openSheet("android");

  await expect
    .poll(() => dialog().getBoundingClientRect().height)
    .toBeCloseTo(PHONE.height * PREVIEW_HEIGHT_SHARE, 0);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect
    .poll(() => dialog().getBoundingClientRect().top)
    .toBeCloseTo(FULLY_OPEN_TOP, 0);
});

test("keeps the other platforms' sheet at 85% of the screen", async () => {
  await openSheet("linux");

  expect(dialog().getBoundingClientRect().height).toBeCloseTo(
    PHONE.height * 0.85,
    0,
  );
});

test("offers Close when Android's sheet already fills 85% of a short window", async () => {
  await openSheet("android");
  await page.viewport(PHONE.width, SHORT_WINDOW);

  await expect
    .poll(() => dialog().getBoundingClientRect().height)
    .toBeCloseTo(SHORT_WINDOW * 0.85, 0);
  await expect
    .element(page.getByRole("button", { name: "Close", exact: true }))
    .toBeVisible();
});

/** Material's level 1, as Chromium reports it. */
const LEVEL_1 =
  "rgba(0, 0, 0, 0.3) 0px 1px 2px 0px, rgba(0, 0, 0, 0.15) 0px 1px 3px 1px";

test("lifts Android's sheet off the page at Material's level 1, as the board's standard sheet", async () => {
  await openSheet("android");

  expect(getComputedStyle(dialog()).boxShadow).toContain(LEVEL_1);
});

test.each(["linux", "ios"] as const)(
  "keeps the sheet on %s without a shadow",
  async (platform) => {
    await openSheet(platform);

    expect(getComputedStyle(dialog()).boxShadow).toBe("none");
  },
);
