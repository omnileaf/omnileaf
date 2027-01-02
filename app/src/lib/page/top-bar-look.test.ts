import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { Button } from "#lib/components/ui/button/index.ts";
import type { Platform } from "#lib/ipc/bindings.ts";
import SeriesBar from "#lib/series/SeriesBar.svelte";
import SectionHeading from "#lib/settings/SectionHeading.svelte";

import PageHeading from "./PageHeading.svelte";
import { followCorePlatform } from "./platform";
import { foldingBarLook, NATIVE_TOP_BAR } from "./top-bar";

const SERIES_BAR_PROPS = {
  title: "Cove",
  onMarkAll: undefined,
  onLabel: undefined,
  onEditDetails: undefined,
  showFolder: { label: "Show folder", onShow: undefined },
};

const PHONE = { width: 402, height: 874 };
const TABLET = { width: 820, height: 1180 };

function onPlatformInLight(platform: Platform): void {
  document.documentElement.dataset.theme = "light";
  followCorePlatform(platform);
}

function asElement(element: Element): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the top bar drew no element");
  }
  return element;
}

function heading(): HTMLElement {
  return asElement(page.getByRole("heading", { level: 1 }).element());
}

function backLink(): HTMLElement {
  return asElement(
    page.getByRole("link", { name: "Back to the library" }).element(),
  );
}

function seriesBar(): HTMLElement {
  return asElement(backLink().closest("header") ?? backLink());
}

function inlineTitle(): HTMLElement {
  return asElement(page.getByText("Cove", { exact: true }).element());
}

beforeEach(async () => {
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

test("sets iOS's large title at 34 on a 41 line, bold in the label colour", async () => {
  onPlatformInLight("ios");
  await render(PageHeading, { title: "Library" });

  const style = getComputedStyle(heading());

  expect(style.fontSize).toBe("34px");
  expect(style.lineHeight).toBe("41px");
  expect(style.fontWeight).toBe("700");
  expect(style.color).toBe("rgb(0, 0, 0)");
});

test("sets Android's page title as title large, centred in a 64 tall bar", async () => {
  onPlatformInLight("android");
  await render(PageHeading, { title: "Library" });

  const style = getComputedStyle(heading());

  expect(style.fontSize).toBe("22px");
  expect(style.lineHeight).toBe("28px");
  expect(style.fontWeight).toBe("400");
  expect(style.color).toBe("rgb(44, 53, 46)");
  expect(heading().getBoundingClientRect().height).toBeCloseTo(64, 0);
});

test("keeps today's page title on Linux", async () => {
  onPlatformInLight("linux");
  await render(PageHeading, { title: "Library" });

  const classes = heading().className;

  expect(classes).toContain("text-page-title");
  expect(classes).not.toContain("native");
});

test("folds iOS's title into a 17 semibold inline title beside 44 glass circles", async () => {
  onPlatformInLight("ios");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  const title = getComputedStyle(inlineTitle());
  const back = getComputedStyle(backLink());

  expect(title.fontSize).toBe("17px");
  expect(title.lineHeight).toBe("22px");
  expect(title.fontWeight).toBe("600");
  expect(backLink().getBoundingClientRect().height).toBeCloseTo(44, 0);
  expect(back.backgroundColor).toBe("rgba(255, 255, 255, 0.7)");
  expect(back.color).toBe("rgb(0, 0, 0)");
});

test("fades an iPhone's page out under its scrolled bar, with no line", async () => {
  onPlatformInLight("ios");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  const style = getComputedStyle(seriesBar());

  expect(style.borderBlockEndWidth).toBe("0px");
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(seriesBar(), "::before").backgroundImage).toContain(
    "linear-gradient",
  );
});

test("blurs nothing behind Android's bare bar buttons", async () => {
  onPlatformInLight("android");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  expect(getComputedStyle(backLink()).backdropFilter).toBe("none");
});

test.each([1, 2])(
  "keeps an iPhone's bar button at 16 points at %s times the text",
  (textScale) => {
    onPlatformInLight("ios");
    document.documentElement.style.setProperty(
      "--text-scale",
      String(textScale),
    );
    const button = document.createElement("button");
    button.className = NATIVE_TOP_BAR.barButton;
    button.textContent = "Done";
    document.body.append(button);
    const size = getComputedStyle(button).fontSize;
    button.remove();
    document.documentElement.style.removeProperty("--text-scale");

    expect(size).toBe("16px");
  },
);

test("spaces Android's top bar action buttons with 4px margins and no gap", () => {
  onPlatformInLight("android");
  const container = document.createElement("div");
  container.className = NATIVE_TOP_BAR.barButtonRow;
  const button = document.createElement("button");
  button.className = "block-native-target inline-native-target";
  container.append(button);
  document.body.append(container);

  expect(getComputedStyle(container).gap).toBe("0px");
  expect(getComputedStyle(button).marginLeft).toBe("4px");
  expect(getComputedStyle(button).marginRight).toBe("4px");
  expect(getComputedStyle(button).width).toBe("40px");
  expect(getComputedStyle(button).height).toBe("40px");
  expect(getComputedStyle(button).color).toBe("rgb(88, 97, 90)");
  container.remove();
});

test("pads Android's folding bar on the trailing edge", () => {
  expect(foldingBarLook("android").row).toContain("pe-xs");
});

test("draws Android's 64 tall bar with a bare back arrow, on the surface container once scrolled", async () => {
  onPlatformInLight("android");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  const back = getComputedStyle(backLink());

  expect(seriesBar().getBoundingClientRect().height).toBeCloseTo(64, 0);
  expect(getComputedStyle(seriesBar()).backgroundColor).toBe(
    "rgb(233, 240, 232)",
  );
  expect(backLink().getBoundingClientRect().width).toBeCloseTo(40, 0);
  expect(back.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(back.color).toBe("rgb(44, 53, 46)");
  expect(
    backLink().querySelector("[data-icon]")?.getAttribute("data-icon"),
  ).toBe("arrow-left");
  expect(getComputedStyle(inlineTitle()).fontSize).toBe("22px");
});

test("keeps today's series bar chips on Linux", async () => {
  onPlatformInLight("linux");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  expect(backLink().className).toContain("bg-card");
  expect(seriesBar().className).toContain("bg-background");
});

test("sets a settings page's Android title as headline small", async () => {
  onPlatformInLight("android");
  await render(SectionHeading, { title: "About" });

  const style = getComputedStyle(heading());

  expect(style.fontSize).toBe("24px");
  expect(style.fontWeight).toBe("400");
});

test("draws a bar's header control as iOS's 44 glass circle", async () => {
  onPlatformInLight("ios");
  await render(Button, {
    look: "header-control",
    "aria-label": "Sort and filter",
    class:
      "block-native-target inline-native-target medium:block-touch-target medium:inline-touch-target",
  });

  const control = asElement(
    page.getByRole("button", { name: "Sort and filter" }).element(),
  );

  expect(control.getBoundingClientRect().height).toBeCloseTo(44, 0);
  expect(getComputedStyle(control).backgroundColor).toBe(
    "rgba(255, 255, 255, 0.7)",
  );
});

test("keeps today's page title on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("ios");
  await render(PageHeading, { title: "Library" });

  const classes = heading().className;

  expect(classes).toContain("text-page-title");
  expect(classes).not.toContain("native");
});

test("sets a large page title on an iPad when asked for one", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("ios");
  await render(PageHeading, { title: "Library", size: "large" });

  expect(heading().className).toContain("text-native-large-title");
});

test("keeps today's page title on an Android tablet when asked for a large one", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("android");
  await render(PageHeading, { title: "Library", size: "large" });

  expect(heading().className).toContain("text-page-title");
});

test.each(["linux", "macos", "windows"] as const)(
  "sets the same page title on %s whether or not a large one is asked for",
  async (platform) => {
    await page.viewport(TABLET.width, TABLET.height);
    onPlatformInLight(platform);
    const { unmount } = await render(PageHeading, { title: "Library" });
    const regular = heading().className;
    await unmount();
    await render(PageHeading, { title: "Library", size: "large" });

    expect(heading().className).toBe(regular);
    expect(heading().className).not.toContain("native-large-title");
  },
);

test("keeps today's regular weight page title on an Android tablet", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("android");
  await render(PageHeading, { title: "Library" });

  const classes = heading().className;

  expect(classes).toContain("text-page-title");
  expect(classes).not.toContain("native");
  expect(getComputedStyle(heading()).fontWeight).toBe("400");
});

test("draws a settings page's title as the large title on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("ios");
  await render(SectionHeading, { title: "About" });

  expect(heading().className).toContain(NATIVE_TOP_BAR.largeTitle);
});

test("draws the series bar's chips as the native circles on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("ios");
  await render(SeriesBar, { ...SERIES_BAR_PROPS, isTitleUnderBar: true });

  expect(backLink().className).toContain("bg-native-bar-button");
  expect(backLink().getBoundingClientRect().height).toBeCloseTo(44, 0);
});

test("keeps today's header control on an iPad", async () => {
  await page.viewport(TABLET.width, TABLET.height);
  onPlatformInLight("ios");
  await render(Button, {
    look: "header-control",
    "aria-label": "Sort and filter",
    class:
      "block-native-target inline-native-target medium:block-touch-target medium:inline-touch-target",
  });

  const control = asElement(
    page.getByRole("button", { name: "Sort and filter" }).element(),
  );

  expect(control.getBoundingClientRect().height).toBeCloseTo(48, 0);
  expect(getComputedStyle(control).backgroundColor).toBe("rgba(0, 0, 0, 0)");
});
