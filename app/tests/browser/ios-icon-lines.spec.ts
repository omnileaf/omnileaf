import {
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";
import { iconsOffTheirLine } from "./icon-lines.ts";
import { type Screen, SCREENS, visit } from "./screens.ts";

const WELCOME = screenNamed("first launch welcome");
const SCREENS_WITH_LED_LINES = [
  screenNamed("folder guide"),
  screenNamed("privacy settings"),
  screenNamed("library settings with a folder that looks empty"),
];

function screenNamed(name: string): Screen {
  const screen = SCREENS.find((one) => one.name === name);
  if (screen === undefined) {
    throw new Error(`no screen is named ${name}`);
  }
  return screen;
}

test.describe("icons before large text", { tag: "@native" }, () => {
  testOnlyInItsWebview("ios");

  for (const screen of SCREENS_WITH_LED_LINES) {
    test.describe(screen.name, () => {
      test.use({ platform: "ios", backend: screen.backend("ios") });

      test("stand on the first line they lead", async ({ page }) => {
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await visit(page, screen, "ios");

        expect(await iconsOffTheirLine(page)).toEqual([]);
      });
    });
  }

  test.describe(WELCOME.name, () => {
    test.use({ platform: "ios", backend: WELCOME.backend("ios") });

    test("stand on the first line of each promise", async ({ page }) => {
      await setTextScale(page, LARGEST_TEXT_SCALE);
      await visit(page, WELCOME, "ios");

      const offsets = await page
        .getByRole("main")
        .getByRole("listitem")
        .evaluateAll((promises) =>
          promises.map((promise) => {
            const icon = promise.querySelector("[data-icon], svg");
            const line = document.createRange();
            const texts = document.createTreeWalker(
              promise,
              NodeFilter.SHOW_TEXT,
              (text) =>
                /\S/u.test(text.textContent ?? "")
                  ? NodeFilter.FILTER_ACCEPT
                  : NodeFilter.FILTER_SKIP,
            );
            const words = texts.nextNode();
            const first = words?.textContent?.search(/\S/u) ?? 0;
            if (icon === null || words === null) {
              throw new Error("the promise has no icon or no words");
            }
            line.setStart(words, first);
            line.setEnd(words, first + 1);
            const [drawn, glyph] = [
              icon.getBoundingClientRect(),
              line.getBoundingClientRect(),
            ];
            return Math.abs(
              drawn.top + drawn.height / 2 - glyph.top - glyph.height / 2,
            );
          }),
        );
      expect(offsets).toHaveLength(3);
      expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
    });
  });
});
