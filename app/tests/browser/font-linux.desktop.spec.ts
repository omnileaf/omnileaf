import {
  DEFAULT_BACKEND,
  expect,
  test,
  testOnlyInItsWebview,
} from "./fixtures.ts";

const FONT_FILE = /geist-latin-wght-normal[^/]*\.woff2$/u;

test.use({ viewport: { width: 1280, height: 800 }, backend: DEFAULT_BACKEND });

test.describe("the interface font on Linux", () => {
  test.use({ platform: "linux" });
  testOnlyInItsWebview("linux");

  test("comes from the app itself and is used for the words on screen", async ({
    page,
  }) => {
    const requested: URL[] = [];
    page.on("request", (request) => requested.push(new URL(request.url())));
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Library", level: 1 }),
    ).toBeVisible();
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter(({ status }) => status === "loaded")
        .map(({ family }) => family.replaceAll('"', ""));
    });

    expect(loaded).toContain("Geist");
    expect(requested.some(({ pathname }) => FONT_FILE.test(pathname))).toBe(
      true,
    );
    expect(
      requested
        .filter(({ protocol }) => protocol.startsWith("http"))
        .filter(({ origin }) => origin !== new URL(page.url()).origin)
        .map(({ href }) => href),
    ).toEqual([]);
  });
});

for (const platform of ["macos", "windows"] as const) {
  test.describe(`the interface font on ${platform}`, () => {
    test.use({ platform });
    testOnlyInItsWebview(platform);

    test("stays the system's own", async ({ page }) => {
      const files: string[] = [];
      page.on("request", (request) => files.push(request.url()));
      await page.goto("/");
      await expect(
        page.getByRole("heading", { name: "Library", level: 1 }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      expect(files.filter((url) => FONT_FILE.test(url))).toEqual([]);
    });
  });
}
