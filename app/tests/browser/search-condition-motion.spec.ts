import type { Locator } from "@playwright/test";

import { expect, test } from "./fixtures.ts";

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

    if (placement === "inline") {
      test("holds the moving search input still as composition begins", async ({
        page,
      }) => {
        await page.goto("/search");
        const field = page.getByLabel(FIELD, { exact: true });
        await field.fill("harbour");

        const motion = await field.evaluate(async (input) => {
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
          if (animation === undefined)
            throw new Error("Missing search field reflow");
          input.dispatchEvent(
            new CompositionEvent("compositionstart", { bubbles: true }),
          );
          await new Promise((resolve) => requestAnimationFrame(resolve));
          await animation.ready;
          const pausedAt = animation.currentTime;
          const state = animation.playState;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const stillAt = animation.currentTime;
          input.dispatchEvent(
            new CompositionEvent("compositionend", { bubbles: true }),
          );
          return { pausedAt, stillAt, state };
        });

        expect(motion.state).toBe("paused");
        expect(motion.stillAt).toBe(motion.pausedAt);
        await expect(page.getByRole("button", { name: UNREAD })).toBeVisible();
        await expect(field).toBeFocused();
        await expect(field).toHaveValue("harbour");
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
