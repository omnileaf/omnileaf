import { afterEach, expect, test, vi } from "vitest";

import { watchTabBarReach } from "./tab-bar-reach";

const BACK = { left: 300, width: 44 };

function place(element: HTMLElement, left: number, width: number): HTMLElement {
  element.style.cssText = `position: fixed; left: ${String(left)}px; width: ${String(width)}px; height: 44px;`;
  document.body.append(element);
  return element;
}

function tabBar(left: number, width: number): HTMLElement {
  const bar = document.createElement("nav");
  bar.dataset["appNavigation"] = "";
  return place(bar, left, width);
}

function back(): HTMLElement {
  return place(document.createElement("a"), BACK.left, BACK.width);
}

afterEach(() => {
  document.body.replaceChildren();
});

test.each([
  ["that starts after it", 360, false],
  ["that starts over it", 320, true],
  ["that starts before it", 200, true],
])("says whether a tab bar %s reaches over Back", (_, left, isUnder) => {
  const onChange = vi.fn();
  tabBar(left, 300);

  watchTabBarReach(back(), onChange);

  expect(onChange).toHaveBeenLastCalledWith(isUnder);
});

test("says so again when the tab bar grows over Back, until it stops watching", async () => {
  const onChange = vi.fn();
  const bar = tabBar(360, 300);
  const stop = watchTabBarReach(back(), onChange);

  place(bar, 320, 380);

  await expect.poll(() => onChange.mock.lastCall).toEqual([true]);
  stop?.();
});

test("says nothing on a screen without a tab bar", () => {
  const onChange = vi.fn();

  watchTabBarReach(back(), onChange);

  expect(onChange).not.toHaveBeenCalled();
});
