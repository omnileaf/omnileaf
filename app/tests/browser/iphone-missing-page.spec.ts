import {
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  sidewaysOverflow,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

const LANGUAGES = ["en", "en-XA"] as const;

test.describe("an address that leads nowhere on an iPhone", () => {
  testOnlyInItsWebview("ios");
  test.use({ platform: "ios" });

  for (const width of [320, 390]) {
    for (const language of LANGUAGES) {
      test(`keeps its words on a screen ${String(width)} wide at the largest text in ${language}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.addInitScript((tag) => {
          window.localStorage.setItem("omnileaf.language", tag);
        }, language);
        await page.goto("/sample/missing-page");

        await expect(page.getByText("/sample/missing-page")).toBeVisible();
        expect(await sidewaysOverflow(page)).toEqual([]);
      });
    }
  }
});
