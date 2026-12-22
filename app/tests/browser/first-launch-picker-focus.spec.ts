import { goToStep } from "./first-launch-steps.ts";
import { DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

let reply: PromiseWithResolvers<null>;
let picks: number;

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => false,
    addLibraryFolder: () => {
      picks += 1;
      return reply.promise;
    },
  },
});

test.beforeEach(() => {
  reply = Promise.withResolvers();
  picks = 0;
});

test.describe("the picker on a narrow desktop window", () => {
  test.use({ viewport: { width: 760, height: 800 } });

  for (const movesFocus of [false, true]) {
    test(
      movesFocus
        ? "keeps later focus when the picker is cancelled"
        : "returns keyboard focus to Add a folder after cancellation",
      async ({ page }) => {
        await goToStep(page, 2);
        const add = page.getByRole("button", { name: "Add a folder" });
        await add.press("Enter");
        await expect(add).toBeDisabled();
        await expect.poll(() => picks).toBe(1);

        const guide = page.getByRole("button", {
          name: "How should my folders look?",
        });
        if (movesFocus) {
          await guide.focus();
        } else {
          await add.press("Enter");
          expect(picks).toBe(1);
        }
        reply.resolve(null);
        await expect(add).toBeEnabled();
        await expect(movesFocus ? guide : add).toBeFocused();
      },
    );
  }
});

test.describe("the prompt before Android's picker", () => {
  test.use({ platform: "android" });

  test(
    "returns keyboard focus to Add a folder when declining the prompt",
    { tag: "@native" },
    async ({ page }) => {
      await goToStep(page, 2);
      const add = page.getByRole("button", { name: "Add a folder" });
      await add.press("Enter");
      const prompt = page.getByRole("alertdialog", { name: "Pick a folder" });
      await expect(prompt).toBeVisible();
      await prompt.getByRole("button", { name: "Not now" }).press("Enter");

      await expect(prompt).toHaveCount(0);
      await expect(add).toBeFocused();
      expect(picks).toBe(0);
    },
  );
});
