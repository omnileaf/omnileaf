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
  delete document.documentElement.dataset.tapTargets;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--system-inset-bottom");
  document.documentElement.style.removeProperty("--system-font-scale");
  document.body.replaceChildren();
});

test.each([
  ["android", "Close reading settings", "20px", "start"],
  ["ios", "Done", "17px", "center"],
] as const)(
  "heads %s's phone sheet with a draggable title, a dismiss button and a clear backdrop",
  async (platform, dismiss, fontSize, alignment) => {
    await openSheet(platform);
    const button = page.getByRole("button", { name: dismiss, exact: true });
    const header = title().parentElement;
    const dragZone = title().closest("[data-sheet-drag]");

    await expect.element(button).toBeVisible();
    expect(getComputedStyle(title()).fontSize).toBe(fontSize);
    expect(getComputedStyle(title()).fontWeight).toBe("600");
    expect(getComputedStyle(title()).textAlign).toBe(alignment);
    expect(dragZone && getComputedStyle(dragZone).touchAction).toBe("none");
    expect(header && getComputedStyle(header).paddingInlineStart).toBe(
      SIDE_PADDING,
    );
    expect(header?.querySelectorAll("svg, [data-icon]")).toHaveLength(
      platform === "android" ? 1 : 0,
    );
    expect(getComputedStyle(scrim()).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  },
);

test.each([
  ["android", "Close reading settings"],
  ["ios", "Done"],
] as const)(
  "returns focus to the page when dismissing %s's phone sheet",
  async (platform, dismiss) => {
    await openSheet(platform);

    await page.getByRole("button", { name: dismiss, exact: true }).click();

    await expect
      .element(page.getByRole("dialog", { name: "Reading settings" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Page 1", exact: true }))
      .toHaveFocus();
  },
);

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

const MIDDLE_HEIGHT_SHARE = 0.54;
const EXPANDED_HEIGHT_SHARE = 0.74;
const LOW_HEIGHT_SHARE = 0.3;
const SHORT_WINDOW = 280;
const WITH_SYSTEM_BAR = {
  android: { width: 390, height: 340, inset: 48 },
  ios: { width: 320, height: 568, inset: 48 },
} as const;
const MINIMUM_BODY = { android: 60, ios: 68 } as const;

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
  const element = document.querySelector("[data-reader-settings]");
  if (!(element instanceof HTMLElement)) {
    throw new Error("the sheet drew no list under its title");
  }
  return element;
}

function hitsRectangle(element: Element, area: DOMRect): boolean {
  return [area.left + 1, area.right - 1].every((x) =>
    [area.top + 1, area.bottom - 1].every((y) =>
      element.contains(document.elementFromPoint(x, y)),
    ),
  );
}

test.each([
  ["android", "Close reading settings", 48, false],
  ["ios", "Done", 44, false],
  ["android", "Close reading settings", 56, true],
] as const)(
  "leaves %s's %s control and %ipx grip fully tappable",
  async (platform, dismiss, target, larger) => {
    if (larger) {
      document.documentElement.dataset.tapTargets = "larger";
    }
    await openSheet(platform);
    const grip = page.getByRole("button", { name: "Expand", exact: true });
    const close = page.getByRole("button", { name: dismiss, exact: true });

    await expect
      .poll(() => dialog().getBoundingClientRect().height)
      .toBeCloseTo(PHONE.height * MIDDLE_HEIGHT_SHARE, 0);
    await expect
      .poll(() => dialog().getBoundingClientRect().bottom)
      .toBeCloseTo(PHONE.height, 0);
    await expect
      .poll(() => {
        const { left, width, top } = dialog().getBoundingClientRect();
        const area = new DOMRect(
          left + (width - target) / 2,
          top,
          target,
          target,
        );
        return hitsRectangle(grip.element(), area);
      })
      .toBe(true);
    const dismissButton = close.element();
    const { left, right, top, bottom, width, height } =
      dismissButton.getBoundingClientRect();
    expect(width).toBeGreaterThanOrEqual(target);
    expect(height).toBeGreaterThanOrEqual(target);
    const centerX = left + width / 2;
    const centerY = top + height / 2;
    for (const [x, y] of [
      [centerX, top + 1],
      [centerX, bottom - 1],
      [left + 1, centerY],
      [right - 1, centerY],
    ] as const) {
      expect(dismissButton.contains(document.elementFromPoint(x, y))).toBe(
        true,
      );
    }
  },
);

test.each(["android", "ios"] as const)(
  "leaves a touch target of the first row above %s's system bar at the low stop",
  async (platform) => {
    const { width, height, inset } = WITH_SYSTEM_BAR[platform];
    document.documentElement.style.setProperty(
      "--system-inset-bottom",
      `${String(inset)}px`,
    );
    await openSheet(platform);
    await page.viewport(width, height);

    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await expect
      .poll(() => dialog().getBoundingClientRect().height)
      .toBeCloseTo(height * EXPANDED_HEIGHT_SHARE, 0);
    const headerHeight =
      list().getBoundingClientRect().top - dialog().getBoundingClientRect().top;
    await page.getByRole("button", { name: "Collapse", exact: true }).click();

    await expect
      .poll(() => dialog().getBoundingClientRect().height)
      .toBeCloseTo(headerHeight + MINIMUM_BODY[platform] + inset, 0);
    expect(height - inset - list().getBoundingClientRect().top).toBeCloseTo(
      MINIMUM_BODY[platform],
      0,
    );
    expect(list().scrollHeight).toBeGreaterThan(list().clientHeight);
  },
);

test.each(["android", "ios"] as const)(
  "opens %s's phone sheet at the middle stop and cycles through the other stops",
  async (platform) => {
    await openSheet(platform);
    const expand = page.getByRole("button", { name: "Expand", exact: true });
    const collapse = page.getByRole("button", {
      name: "Collapse",
      exact: true,
    });
    const height = () => dialog().getBoundingClientRect().height;

    await expect
      .poll(height)
      .toBeCloseTo(PHONE.height * MIDDLE_HEIGHT_SHARE, 0);
    await expand.click();
    await expect
      .poll(height)
      .toBeCloseTo(PHONE.height * EXPANDED_HEIGHT_SHARE, 0);
    await collapse.click();
    await expect.poll(height).toBeCloseTo(PHONE.height * LOW_HEIGHT_SHARE, 0);
    expect(getComputedStyle(list()).overflowY).toBe("auto");
    expect(list().scrollHeight).toBeGreaterThan(list().clientHeight);
    await expand.click();
    await expect
      .poll(height)
      .toBeCloseTo(PHONE.height * MIDDLE_HEIGHT_SHARE, 0);
  },
);

test("leaves room to preview above the generic settings sheet", async () => {
  await openSheet("linux");

  expect(dialog().getBoundingClientRect().height).toBeCloseTo(
    PHONE.height * 0.6,
    0,
  );
});

test("keeps the header and a scrollable list visible at the low stop in a short window", async () => {
  await openSheet("android");
  await page.viewport(PHONE.width, SHORT_WINDOW);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await page.getByRole("button", { name: "Collapse", exact: true }).click();

  const height = () => dialog().getBoundingClientRect().height;
  await expect.poll(height).toBeLessThan(SHORT_WINDOW * EXPANDED_HEIGHT_SHARE);
  expect(height()).toBeGreaterThan(SHORT_WINDOW * LOW_HEIGHT_SHARE);
  expect(list().clientHeight).toBeGreaterThan(0);
  await expect
    .element(page.getByRole("button", { name: "Close reading settings" }))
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

test.each([
  [1.3, 23.6],
  [2, 32],
])(
  "draws the title at %s times the text of an Android phone as its other sheets do",
  async (systemScale, shown) => {
    await openSheet("android");
    document.documentElement.style.setProperty(
      "--system-font-scale",
      String(systemScale),
    );

    const drawn = Number.parseFloat(getComputedStyle(title()).fontSize);

    expect(drawn * systemScale).toBeCloseTo(shown, 1);
  },
);
