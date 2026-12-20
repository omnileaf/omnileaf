import { expect, test } from "./fixtures.ts";
import { listenForPageErrors } from "./page-errors.ts";

const LOOP_NOTICE =
  "ResizeObserver loop completed with undelivered notifications.";

const wordsOf = (message: string): string =>
  message.replace(/^(Uncaught )?Error: /u, "");

test.describe("listening for page errors", () => {
  test("hears nothing from a ResizeObserver loop notice, which throws nothing", async ({
    page,
  }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate((message) => {
      window.dispatchEvent(new ErrorEvent("error", { message }));
    }, LOOP_NOTICE);

    expect(await heard()).toEqual([]);
  });

  test("hears an error that is thrown", async ({ page }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error("a heading failed to refit");
      });
    });

    await expect
      .poll(async () => (await heard()).map(wordsOf))
      .toEqual(["a heading failed to refit"]);
  });

  test("hears an error that is thrown with the loop notice's words", async ({
    page,
  }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate((message) => {
      setTimeout(() => {
        throw new Error(message);
      });
    }, LOOP_NOTICE);

    await expect
      .poll(async () => (await heard()).map(wordsOf))
      .toEqual([LOOP_NOTICE]);
  });

  test("hears a rejected promise nothing caught", async ({ page }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate(() => {
      void Promise.reject(new Error("a refit was rejected"));
    });

    await expect.poll(heard).toEqual(["Error: a refit was rejected"]);
  });

  test("hears an error the app announces as an interface error", async ({
    page,
  }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent("omnileaf:interface-error", { detail: "a part broke" }),
      );
    });

    expect(await heard()).toEqual(["a part broke"]);
  });

  test("hears a nothing-thrown error that only starts like the loop notice", async ({
    page,
  }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");

    await page.evaluate(() => {
      window.dispatchEvent(
        new ErrorEvent("error", {
          message: "ResizeObserver loop of a different kind",
        }),
      );
    });

    expect(await heard()).toEqual(["ResizeObserver loop of a different kind"]);
  });

  test("still hears an error thrown before the page reloaded", async ({
    page,
  }) => {
    const heard = await listenForPageErrors(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => {
      setTimeout(() => {
        throw new Error("a heading failed to refit");
      });
    });
    await expect.poll(async () => (await heard()).length).toBe(1);

    await page.reload();

    expect((await heard()).map(wordsOf)).toEqual(["a heading failed to refit"]);
  });
});
