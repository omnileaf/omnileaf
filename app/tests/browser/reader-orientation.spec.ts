import type { Locator, Page } from "@playwright/test";

import { CommandFailure } from "./fake-backend.ts";
import { expect, onPlatform, test } from "./fixtures.ts";
import { BOOK_ID, readerBackend, servePages } from "./reader-book.ts";

async function openReader(page: Page): Promise<void> {
  await servePages(page);
  await page.goto(`/read/${BOOK_ID}`);
}

async function clickReaderControl(page: Page, control: Locator): Promise<void> {
  const showControls = page.getByRole("button", { name: "Show the controls" });
  await expect(showControls.or(control).first()).toBeVisible();
  if (await showControls.isVisible()) {
    await showControls.click();
  }
  await control.click();
}

async function openSettings(page: Page): Promise<void> {
  await clickReaderControl(
    page,
    page.getByRole("button", { name: "Reading settings", exact: true }),
  );
}

test.describe("reader orientation on Android", () => {
  const requests: string[] = [];
  let portrait = Promise.withResolvers<boolean>();

  test.use({
    backend: {
      ...readerBackend(onPlatform("android").backend),
      orientScreen: (orientation) => {
        requests.push(orientation);
        return orientation === "portrait" ? portrait.promise : true;
      },
    },
  });

  test.beforeEach(() => {
    requests.length = 0;
    portrait = Promise.withResolvers<boolean>();
  });

  test("keeps the page and choice through a resize and restores the app policy on exit", async ({
    page,
  }) => {
    await openReader(page);
    const slider = page.getByRole("slider", { name: "Page" });
    await expect(slider).toHaveAttribute("aria-valuenow", "1");
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", { name: "Orientation" });
    await expect(
      orientation.getByRole("radio", { name: "System" }),
    ).toBeChecked();

    await orientation.getByRole("radio", { name: "Landscape" }).click();
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();
    await expect.poll(() => requests).toEqual(["followDevice", "landscape"]);
    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await openSettings(page);
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();

    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
    await clickReaderControl(
      page,
      page.getByRole("link", { name: /^Back to Sample Series/ }),
    );
    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "landscape", "portraitOnPhones"]);
  });

  test("serializes rapid choices and keeps the latest selection after a stale failure", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", { name: "Orientation" });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);

    await orientation.getByRole("radio", { name: "Landscape" }).click();
    expect(requests).toEqual(["followDevice", "portrait"]);
    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "landscape"]);
    await expect(
      orientation.getByRole("radio", { name: "Landscape" }),
    ).toBeChecked();
    await expect(
      page.getByText("Couldn’t change the orientation."),
    ).toHaveCount(0);
  });
  test("restores the last applied choice if a turn fails", async ({ page }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", { name: "Orientation" });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect(page.getByText("Changing orientation…")).toBeVisible();

    portrait.reject(
      new CommandFailure({ code: "internal", message: "turn failed" }),
    );

    await expect(
      page.getByText("Couldn’t change the orientation."),
    ).toBeVisible();
    await expect(
      orientation.getByRole("radio", { name: "System" }),
    ).toBeChecked();
  });

  test("withdraws the control if the display stops accepting orientation locks", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", { name: "Orientation" });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect(page.getByText("Changing orientation…")).toBeVisible();

    portrait.resolve(false);

    await expect(orientation).toHaveCount(0);
    await expect(
      page.getByText("Couldn’t change the orientation."),
    ).toBeVisible();
  });

  test("restores the app policy after a pending turn and skips the abandoned choice", async ({
    page,
  }) => {
    await openReader(page);
    await openSettings(page);
    const orientation = page.getByRole("radiogroup", { name: "Orientation" });
    await orientation.getByRole("radio", { name: "Portrait" }).click();
    await expect.poll(() => requests).toEqual(["followDevice", "portrait"]);
    await orientation.getByRole("radio", { name: "Landscape" }).click();

    await page.keyboard.press("Escape");
    await expect(orientation).toHaveCount(0);
    await clickReaderControl(
      page,
      page.getByRole("link", { name: /^Back to Sample Series/ }),
    );
    await expect(page).not.toHaveURL(new RegExp(`/read/${BOOK_ID}$`));
    portrait.resolve(true);

    await expect
      .poll(() => requests)
      .toEqual(["followDevice", "portrait", "portraitOnPhones"]);
  });
});

for (const platform of ["android", "ios", "linux"] as const) {
  test.describe(`reader orientation on ${platform}`, () => {
    test.use({ backend: readerBackend(onPlatform(platform).backend) });

    test("omits the orientation control", async ({ page }) => {
      await openReader(page);
      await openSettings(page);

      await expect(page.getByText("Orientation", { exact: true })).toHaveCount(
        0,
      );
    });
  });
}
