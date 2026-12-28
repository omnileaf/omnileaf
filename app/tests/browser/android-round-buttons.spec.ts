import type { Locator, Page } from "@playwright/test";

import { boxOf, expect, test } from "./fixtures.ts";
import { SCREENS, type Screen, visit } from "./screens.ts";

const CROPPING = "reader cropping a panel";
const LARGE_BUTTON_HEIGHT = 56;
const TALL_BUTTON_HEIGHT = 80;
const PRESSED_CORNER = "12px";
const PROBE = "data-pressed-probe";

function croppingScreen(): Screen {
  const screen = SCREENS.find(({ name }) => name === CROPPING);
  if (screen === undefined) {
    throw new Error(`no screen is named ${CROPPING}`);
  }
  return screen;
}

const cropping = croppingScreen();

test.use({ backend: cropping.backend("android") });

async function openTallButton(page: Page): Promise<Locator> {
  await visit(page, cropping, "android");
  const button = page.getByRole("button", { name: "Review crop", exact: true });
  expect((await boxOf(button)).height).toBe(LARGE_BUTTON_HEIGHT);
  await button.evaluate((element, height) => {
    element.style.blockSize = `${String(height)}px`;
  }, TALL_BUTTON_HEIGHT);
  return button;
}

async function press(page: Page, button: Locator): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Animation.enable");
  await devtools.send("Animation.setPlaybackRate", { playbackRate: 0.01 });
  await devtools.send("DOM.enable");
  await devtools.send("CSS.enable");
  const { root } = await devtools.send("DOM.getDocument");
  await button.evaluate((element, probe) => {
    element.setAttribute(probe, "");
  }, PROBE);
  const { nodeId } = await devtools.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: `[${PROBE}]`,
  });
  await devtools.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["active"],
  });
}

function cornerMotion(button: Locator): Promise<unknown[]> {
  return button.evaluate((element) =>
    element
      .getAnimations()
      .filter(
        (motion): motion is CSSTransition =>
          motion instanceof CSSTransition &&
          motion.transitionProperty === "border-top-left-radius",
      )
      .flatMap((motion) =>
        (motion.effect as KeyframeEffect)
          .getKeyframes()
          .map((frame) => frame["borderTopLeftRadius"]),
      ),
  );
}

test.describe("a tall button on an Android phone", { tag: "@native" }, () => {
  test.beforeEach(({ platform }) => {
    test.skip(platform !== "android", "Android's corners");
  });

  test("moves its corners from half its height at once when pressed", async ({
    page,
  }) => {
    const button = await openTallButton(page);
    const round = `${String(TALL_BUTTON_HEIGHT / 2)}px`;
    await expect(button).toHaveCSS("border-top-left-radius", round);

    await press(page, button);

    expect(await cornerMotion(button)).toEqual([round, PRESSED_CORNER]);
  });
});
