import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import AndroidTopAppBarHarness from "./AndroidTopAppBarHarness.svelte";
import { followCorePlatform } from "./platform";

const PHONE = { width: 390, height: 844 };
const STATUS_BAR_PX = 24;
const BOARD = {
  bar: { y: 0, height: 88 },
  back: { x: 8, y: 36, width: 40, height: 40 },
  title: { x: 16, y: 92, height: 32 },
  subtitle: { x: 16, y: 124, height: 20 },
  smallTitle: { x: 52 },
  endWithSubtitle: 160,
  endWithTitleAlone: 136,
  onSurface: "rgb(44, 53, 46)",
  muted: "rgb(88, 97, 90)",
  scrolledFill: "rgb(233, 240, 232)",
} as const;
const NAME = "Author A";
const COUNT = "3 series in your library";

beforeEach(async () => {
  followCorePlatform("android");
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.setProperty(
    "--system-inset-top",
    `${String(STATUS_BAR_PX)}px`,
  );
  await page.viewport(PHONE.width, PHONE.height);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.documentElement.style.removeProperty("--system-inset-top");
  document.body.replaceChildren();
});

function asElement(element: Element | null): HTMLElement {
  if (!(element instanceof HTMLElement)) {
    throw new Error("the top app bar drew no such element");
  }
  return element;
}

function backLink(): HTMLElement {
  return asElement(
    page.getByRole("link", { name: "Back to Sample Series 04" }).element(),
  );
}

function bar(): HTMLElement {
  return asElement(document.querySelector("[data-title-bar]"));
}

function heading(): HTMLElement {
  return asElement(page.getByRole("heading", { level: 1 }).element());
}

function subtitle(): HTMLElement {
  return asElement(page.getByText(COUNT, { exact: true }).element());
}

function contentTop(): number {
  return asElement(
    document.querySelector("main > :last-child"),
  ).getBoundingClientRect().y;
}

test("rests as a 64 tall row under the status bar, clear of any fill", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });

  const box = bar().getBoundingClientRect();

  expect(box.y).toBeCloseTo(BOARD.bar.y, 0);
  expect(box.height).toBeCloseTo(BOARD.bar.height, 0);
  expect(getComputedStyle(bar()).backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test("holds a bare 40 back arrow in the on-surface colour at the bar's start", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });

  const box = backLink().getBoundingClientRect();
  const style = getComputedStyle(backLink());

  expect(box.x).toBeCloseTo(BOARD.back.x, 0);
  expect(box.y).toBeCloseTo(BOARD.back.y, 0);
  expect(box.width).toBeCloseTo(BOARD.back.width, 0);
  expect(box.height).toBeCloseTo(BOARD.back.height, 0);
  expect(style.color).toBe(BOARD.onSurface);
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(
    backLink().querySelector("[data-icon]")?.getAttribute("data-icon"),
  ).toBe("arrow-left");
});

test("sets the title as headline small under the bar, at the page's start", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });

  const box = heading().getBoundingClientRect();
  const style = getComputedStyle(heading());

  expect(box.x).toBeCloseTo(BOARD.title.x, 0);
  expect(box.y).toBeCloseTo(BOARD.title.y, 0);
  expect(box.height).toBeCloseTo(BOARD.title.height, 0);
  expect(style.fontSize).toBe("24px");
  expect(style.lineHeight).toBe("32px");
  expect(style.fontWeight).toBe("400");
  expect(style.color).toBe(BOARD.onSurface);
});

test("puts the subtitle in muted label large right under the title", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });

  const box = subtitle().getBoundingClientRect();
  const style = getComputedStyle(subtitle());

  expect(box.x).toBeCloseTo(BOARD.subtitle.x, 0);
  expect(box.y).toBeCloseTo(BOARD.subtitle.y, 0);
  expect(box.height).toBeCloseTo(BOARD.subtitle.height, 0);
  expect(style.fontSize).toBe("14px");
  expect(style.lineHeight).toBe("20px");
  expect(style.fontWeight).toBe("500");
  expect(style.color).toBe(BOARD.muted);
});

test("ends 16 under the subtitle", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });

  expect(contentTop()).toBeCloseTo(BOARD.endWithSubtitle, 0);
});

test("ends 12 under a title with no subtitle", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME });

  expect(contentTop()).toBeCloseTo(BOARD.endWithTitleAlone, 0);
});

test("folds the title into the filled bar once it scrolls under it", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });
  const folded = asElement(
    bar().querySelector("[aria-hidden=true]:not([data-icon])"),
  );

  asElement(document.querySelector("main")).scrollTo({ top: 200 });

  await expect
    .poll(() => getComputedStyle(bar()).backgroundColor)
    .toBe(BOARD.scrolledFill);
  await expect.poll(() => getComputedStyle(folded).opacity).toBe("1");
  expect(folded.textContent.trim()).toBe(NAME);
  expect(getComputedStyle(folded).fontSize).toBe("22px");
});

test("cuts off and fades as much of the title as has gone under the bar, and leaves the subtitle whole", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, subtitle: COUNT });
  const quarterUnder =
    BOARD.title.y - BOARD.bar.height + BOARD.title.height / 4;

  asElement(document.querySelector("main")).scrollTo({ top: quarterUnder });

  await expect
    .poll(() => getComputedStyle(heading()).clipPath)
    .toBe("inset(25% 0px 0px)");
  expect(getComputedStyle(heading()).opacity).toBe("0.75");
  expect(getComputedStyle(subtitle()).clipPath).toBe("none");
  expect(getComputedStyle(subtitle()).opacity).toBe("1");
});

test("sets a small bar's title in the bar as title large, beside the back arrow", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, size: "small" });

  const box = heading().getBoundingClientRect();
  const style = getComputedStyle(heading());

  expect(heading().closest("[data-title-bar]")).toBe(bar());
  expect(box.x).toBeCloseTo(BOARD.smallTitle.x, 0);
  expect(style.fontSize).toBe("22px");
  expect(style.lineHeight).toBe("28px");
  expect(bar().getBoundingClientRect().height).toBeCloseTo(BOARD.bar.height, 0);
  expect(contentTop()).toBeCloseTo(BOARD.bar.height, 0);
});

test("fills a small bar as soon as the page scrolls", async () => {
  await render(AndroidTopAppBarHarness, { title: NAME, size: "small" });

  asElement(document.querySelector("main")).scrollTo({ top: 1 });

  await expect
    .poll(() => getComputedStyle(bar()).backgroundColor)
    .toBe(BOARD.scrolledFill);
});
