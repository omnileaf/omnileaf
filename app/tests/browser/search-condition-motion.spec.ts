import type { Locator } from "@playwright/test";

import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

const FIELD = "Search your library";
const UNREAD = "Remove the Unread filter";
const STARTED = "Remove the Started filter";
const ANIMATIONS_PREFERENCE = "omnileaf.animationsStill";

function reflows(target: Locator): Promise<number> {
  return target.evaluate(
    (node) =>
      node
        .getAnimations()
        .filter(
          (animation) =>
            animation.effect instanceof KeyframeEffect &&
            animation.effect
              .getKeyframes()
              .some((frame) => frame.translate !== undefined),
        ).length,
  );
}

for (const placement of ["inline", "row"] as const) {
  test.describe(placement, () => {
    test.use({
      platform: placement === "inline" ? "ios" : "linux",
      viewport: { width: 390, height: 844 },
    });

    test("keeps interim composition in the field and maps the committed caret", async ({
      page,
    }) => {
      await page.goto("/search");
      const field = page.getByLabel(FIELD, { exact: true });
      await field.focus();
      await field.fill("harbour");
      const remove = page.getByRole("button", { name: UNREAD });
      const before = await field.boundingBox();

      await field.evaluate((input) => {
        if (!(input instanceof HTMLInputElement))
          throw new Error("Missing input");
        input.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true }),
        );
        input.value = "unread harbour";
        input.setSelectionRange(7, 7);
        input.dispatchEvent(
          new InputEvent("input", { bubbles: true, isComposing: true }),
        );
        input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });

      await expect(remove).toHaveCount(0);
      await expect(field).toHaveValue("unread harbour");
      await expect(field).toBeFocused();
      expect(await field.boundingBox()).toEqual(before);

      await field.dispatchEvent("compositionend", { data: "unread " });
      await expect(remove).toBeVisible();
      await expect(field).toHaveValue("harbour");
      await expect(field).toBeFocused();
      expect(
        await field.evaluate(
          (input) => input instanceof HTMLInputElement && input.selectionStart,
        ),
      ).toBe(0);
      await field.press("X");
      await expect(field).toHaveValue("Xharbour");
    });

    test.describe("with outstanding results", () => {
      let requested = Promise.withResolvers<void>();
      let release = Promise.withResolvers<void>();

      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySearch: async (_after, search) => {
            if (search.text === "harbour") {
              requested.resolve();
              await release.promise;
            }
            return { series: [], next: null };
          },
        },
      });

      test.beforeEach(() => {
        requested = Promise.withResolvers();
        release = Promise.withResolvers();
      });

      test.afterEach(() => {
        release.resolve();
      });

      for (const action of ["click", "tap"] as const) {
        test(`keeps focus and the selected range when removing with a ${action}`, async ({
          page,
        }) => {
          test.skip(
            action === "tap" && !test.info().project.use.hasTouch,
            "touch context required",
          );
          await page.goto("/search");
          const field = page.getByLabel(FIELD, { exact: true });
          await field.fill("unread harbour");
          await requested.promise;
          await field.evaluate((input) => {
            if (!(input instanceof HTMLInputElement))
              throw new Error("Missing input");
            input.setSelectionRange(1, 5, "backward");
            input.addEventListener("focusout", () => {
              input.dataset.lostFocus = "true";
            });
          });
          await page.getByRole("button", { name: UNREAD })[action]();
          await expect(page.getByRole("button", { name: UNREAD })).toHaveCount(
            0,
          );
          await expect(field).toBeFocused();
          await expect(field).not.toHaveAttribute("data-lost-focus");
          expect(
            await field.evaluate(
              (input) =>
                input instanceof HTMLInputElement && [
                  input.selectionStart,
                  input.selectionEnd,
                  input.selectionDirection,
                ],
            ),
          ).toEqual([1, 5, "backward"]);
          await expect(field).toHaveValue("harbour");
        });
      }
    });

    test("keeps a trusted Chromium composition active through Clear and removal", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "Chromium input protocol");
      await page.goto("/search");
      const field = page.getByLabel(FIELD, { exact: true });
      await field.fill("unread harbour");
      const unread = page.getByRole("button", { name: UNREAD });
      await expect(unread).toBeVisible();
      await field.evaluate((input) => {
        if (!(input instanceof HTMLInputElement))
          throw new Error("Missing input");
        input.setSelectionRange(0, 0);
        input.addEventListener("focusout", () => {
          input.dataset.lostFocus = "true";
        });
        input.addEventListener("compositionend", () => {
          input.dataset.endedComposition = "true";
        });
      });
      const session = await page.context().newCDPSession(page);
      await session.send("Input.imeSetComposition", {
        text: "finished ",
        selectionStart: 9,
        selectionEnd: 9,
      });
      await expect(field).toHaveValue("finished harbour");

      await page.getByRole("button", { name: "Clear", exact: true }).click();
      await unread.click();
      await expect(unread).toHaveCount(0);
      await expect(field).toBeFocused();
      await expect(field).not.toHaveAttribute("data-lost-focus");
      await expect(field).not.toHaveAttribute("data-ended-composition");
      await expect(field).toHaveValue("finished harbour");
      const finished = page.getByRole("button", {
        name: "Remove the Finished filter",
      });
      await expect(finished).toHaveCount(0);
      await session.send("Input.insertText", { text: "finished " });
      await expect(finished).toBeVisible();
      await expect(field).toHaveValue("harbour");
    });

    if (placement === "inline") {
      test("settles the moving input immediately when composition begins", async ({
        page,
      }) => {
        await page.goto("/search");
        const field = page.getByLabel(FIELD, { exact: true });
        await field.fill("harbour");

        const motion = await field.evaluate(async (input, unreadName) => {
          if (!(input instanceof HTMLInputElement))
            throw new Error("Missing input");
          input.value = "unread harbour";
          input.dispatchEvent(new InputEvent("input", { bubbles: true }));
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const animation = input
            .getAnimations()
            .find(
              (candidate) =>
                candidate.effect instanceof KeyframeEffect &&
                candidate.effect
                  .getKeyframes()
                  .some((frame) => frame.translate !== undefined),
            );
          const unread = document.querySelector(
            `button[aria-label="${unreadName}"]`,
          );
          if (animation === undefined || unread === null)
            throw new Error("Missing search field reflow");
          animation.pause();
          animation.currentTime = 0;
          input.dispatchEvent(
            new CompositionEvent("compositionstart", { bubbles: true }),
          );
          const { x, y, width, height } = unread.getBoundingClientRect();
          const clickable = unread.contains(
            document.elementFromPoint(x + width / 2, y + height / 2),
          );
          const settled = input.getBoundingClientRect().toJSON();
          input.value = "finished harbour";
          input.dispatchEvent(
            new InputEvent("input", { bubbles: true, isComposing: true }),
          );
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const during = input.getBoundingClientRect().toJSON();
          return { state: animation.playState, clickable, settled, during };
        }, UNREAD);

        expect(motion.state).toBe("idle");
        expect(motion.clickable).toBe(true);
        expect(motion.during).toEqual(motion.settled);
        await expect(field).toHaveValue("finished harbour");
        await expect(
          page.getByRole("button", { name: "Remove the Finished filter" }),
        ).toHaveCount(0);
      });

      test("keeps a surviving token visible and cancels its effect on another removal", async ({
        page,
      }) => {
        await page.goto("/search");
        const field = page.getByLabel(FIELD, { exact: true });
        await field.fill("finished unread harbour");
        const finished = page.getByRole("button", {
          name: "Remove the Finished filter",
        });
        const unread = page.getByRole("button", { name: UNREAD });
        await expect.poll(() => reflows(field)).toBe(0);
        await finished.click();
        const visible = await unread.evaluate((token) => {
          const animation = token.getAnimations()[0];
          const strip = token.parentElement;
          if (animation === undefined || strip === null)
            throw new Error("Missing token reflow");
          animation.pause();
          animation.currentTime = 0;
          const bounds = token.getBoundingClientRect();
          const clipped = strip.getBoundingClientRect();
          const left = Math.max(bounds.left, clipped.left);
          const right = Math.min(bounds.right, clipped.right);
          token.addEventListener("click", () => {
            animation.addEventListener("cancel", () => {
              document.documentElement.dataset.tokenMotion =
                animation.playState;
            });
          });
          return {
            width: right - left,
            x: (left + right) / 2,
            y: bounds.y + bounds.height / 2,
          };
        });

        expect(visible.width).toBeGreaterThan(0);
        await page.mouse.click(visible.x, visible.y);
        await expect(unread).toHaveCount(0);
        await expect(page.locator("html")).toHaveAttribute(
          "data-token-motion",
          "idle",
        );
      });
    }

    for (const motion of ["normal", "reduced", "off"] as const) {
      test(`reflows retained conditions with motion ${motion} in RTL at 200% text size`, async ({
        page,
      }) => {
        if (motion === "reduced")
          await page.emulateMedia({ reducedMotion: "reduce" });
        if (motion === "off") {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "navigation");
          }, ANIMATIONS_PREFERENCE);
        }
        await page.goto("/search");
        const field = page.getByLabel(FIELD, { exact: true });
        await page.evaluate(() => {
          document.documentElement.dir = "rtl";
          document.documentElement.style.fontSize = "200%";
        });
        await field.fill("unread started harbour");
        const unread = page.getByRole("button", { name: UNREAD });
        const started = page.getByRole("button", { name: STARTED });
        await expect(started).toBeVisible();
        await unread.focus();
        await unread.press("Enter");
        await expect(unread).toHaveCount(0);
        const moving =
          placement === "inline"
            ? started
            : page.getByRole("listitem").filter({ has: started });
        expect(await reflows(moving)).toBe(motion === "normal" ? 1 : 0);
        await expect(field).toBeFocused();
        await expect(field).toHaveValue("harbour");
        const scope = page.getByRole("button", { name: "Everything" });
        await scope.focus();
        await started.dispatchEvent("click");
        await expect(started).toHaveCount(0);
        await expect(scope).toBeFocused();
        await expect.poll(() => reflows(field)).toBe(0);
      });
    }
  });
}
