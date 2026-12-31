import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";

import { followCorePlatform } from "./platform";
import { watchIphoneTurn } from "./phone-turn";

beforeEach(async () => {
  await page.viewport(390, 844);
});

afterEach(() => {
  delete document.documentElement.dataset.platform;
});

const TURNED = { width: 580, height: 320 };

test("tells of an iPhone's turn until it is let go", async () => {
  followCorePlatform("ios");
  const onTurn = vi.fn();
  const letGo = watchIphoneTurn(onTurn);

  await page.viewport(TURNED.width, TURNED.height);
  await vi.waitFor(() => {
    expect(onTurn).toHaveBeenCalledOnce();
  });

  letGo();
  await page.viewport(390, 844);
  expect(onTurn).toHaveBeenCalledOnce();
});

test("says nothing of an Android phone's turn", async () => {
  followCorePlatform("android");
  const onTurn = vi.fn();
  const letGo = watchIphoneTurn(onTurn);
  const side = window.matchMedia("(orientation: landscape)");
  const isTurned = new Promise((resolve) => {
    side.addEventListener("change", resolve, { once: true });
  });

  await page.viewport(TURNED.width, TURNED.height);
  await isTurned;

  expect(onTurn).not.toHaveBeenCalled();
  letGo();
});
