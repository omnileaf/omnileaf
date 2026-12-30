import { afterEach, expect, test, vi } from "vitest";

import { followTitleUnderBar, titleShownInBar } from "./title-under-bar";

const BAR_PX = 64;
const TITLE_PX = 40;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test("shows nothing of the title in the bar while the page's own title is below it", () => {
  expect(titleShownInBar({ top: BAR_PX, height: TITLE_PX }, BAR_PX)).toBe(0);
  expect(titleShownInBar({ top: 200, height: TITLE_PX }, BAR_PX)).toBe(0);
});

test("shows the title in the bar as far as the page's own title has gone under it", () => {
  expect(titleShownInBar({ top: BAR_PX - 10, height: TITLE_PX }, BAR_PX)).toBe(
    0.25,
  );
  expect(titleShownInBar({ top: BAR_PX - 20, height: TITLE_PX }, BAR_PX)).toBe(
    0.5,
  );
});

test("shows the whole title once the page's own title has just left under the bar", () => {
  expect(
    titleShownInBar({ top: BAR_PX - TITLE_PX, height: TITLE_PX }, BAR_PX),
  ).toBe(1);
  expect(titleShownInBar({ top: -500, height: TITLE_PX }, BAR_PX)).toBe(1);
});

function screenWithTitle(): {
  main: HTMLElement;
  bar: HTMLElement;
  title: HTMLElement;
} {
  const main = document.createElement("main");
  main.style.cssText = "position: fixed; inset: 0; overflow-y: auto;";
  const bar = document.createElement("header");
  bar.style.cssText = `position: sticky; top: 0; height: ${String(BAR_PX)}px;`;
  const title = document.createElement("h1");
  title.style.cssText = `margin: 0; margin-top: 100px; height: ${String(TITLE_PX)}px;`;
  const rest = document.createElement("div");
  rest.style.height = "3000px";
  main.append(bar, title, rest);
  document.body.append(main);
  return { main, bar, title };
}

test("follows the page's title as the screen scrolls", () => {
  const { main, bar } = screenWithTitle();
  const shown: number[] = [];

  const stop = followTitleUnderBar(bar, (part) => shown.push(part));
  main.scrollTop = 120;
  main.dispatchEvent(new Event("scroll"));
  stop();
  main.scrollTop = 400;
  main.dispatchEvent(new Event("scroll"));

  expect(shown).toEqual([0, 0.5]);
});

test("follows the page's title when it grows without a scroll", async () => {
  const { main, bar, title } = screenWithTitle();
  main.scrollTop = 120;
  const shown: number[] = [];
  const stop = followTitleUnderBar(bar, (part) => shown.push(part));

  title.style.height = `${String(TITLE_PX * 2)}px`;
  await new Promise((frame) => requestAnimationFrame(frame));
  await new Promise((frame) => requestAnimationFrame(frame));
  stop();

  expect(shown.at(-1)).toBe(0.25);
});

async function framesPassed(count: number): Promise<void> {
  for (let passed = 0; passed < count; passed += 1) {
    await new Promise((frame) => requestAnimationFrame(frame));
  }
}

test("says nothing more on a scroll once the title has gone, until it comes back", async () => {
  const { main, bar } = screenWithTitle();
  const shown: number[] = [];
  const stop = followTitleUnderBar(bar, (part) => shown.push(part));
  main.scrollTop = 400;
  await expect.poll(() => shown.at(-1)).toBe(1);
  await framesPassed(3);
  const saidOnceGone = shown.length;

  main.scrollTop = 800;
  await framesPassed(3);
  const saidWhileGone = shown.length;
  main.scrollTop = 120;

  await expect.poll(() => shown.at(-1)).toBe(0.5);
  stop();
  expect(saidWhileGone).toBe(saidOnceGone);
});

test("follows a title drawn in place of one that had gone", async () => {
  const { main, bar, title } = screenWithTitle();
  const shown: number[] = [];
  const stop = followTitleUnderBar(bar, (part) => shown.push(part));
  main.scrollTop = 400;
  await expect.poll(() => shown.at(-1)).toBe(1);
  await framesPassed(3);

  title.replaceWith(title.cloneNode(true));
  await framesPassed(3);
  main.scrollTop = 120;

  await expect.poll(() => shown.at(-1)).toBe(0.5);
  stop();
});

const PAGE_PADDING_PX = 65;

/** Watches as Android's older web views do, which leave a root element's own padding out of the area they watch. */
class PaddingLeftOut extends IntersectionObserver {
  constructor(
    onSeen: IntersectionObserverCallback,
    options: IntersectionObserverInit = {},
  ) {
    const { root, rootMargin = "0px" } = options;
    const padding =
      root instanceof Element
        ? Number.parseFloat(getComputedStyle(root).paddingTop)
        : 0;
    super(onSeen, {
      ...options,
      rootMargin: `${String(Number.parseFloat(rootMargin) - padding)}px 0px 0px 0px`,
    });
  }
}

test("follows the title on a web view that leaves the page's padding out", async () => {
  vi.stubGlobal("IntersectionObserver", PaddingLeftOut);
  const { main, bar, title } = screenWithTitle();
  main.style.paddingTop = `${String(PAGE_PADDING_PX)}px`;
  bar.style.marginTop = `${String(-PAGE_PADDING_PX)}px`;
  title.style.marginTop = "0";
  const shown: number[] = [];
  const stop = followTitleUnderBar(bar, (part) => shown.push(part));
  await framesPassed(3);

  main.scrollTop = TITLE_PX / 2;
  await framesPassed(3);
  const halfUnder = shown.at(-1);
  main.scrollTop = TITLE_PX;
  await framesPassed(3);
  const gone = shown.at(-1);
  main.scrollTop = 0;
  await framesPassed(3);
  stop();

  expect([halfUnder, gone, shown.at(-1)]).toEqual([0.5, 1, 0]);
});
