import type { StandInKind } from "../../src/lib/ipc/bindings.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { expect, test } from "./fixtures.ts";
import {
  backendMissingAShare,
  backendOn,
  MISSING_SHARE_FOLDER,
  turnOnScreenshotMode,
} from "./screenshot-mode-names.ts";
import { serveSampleArt } from "./screens.ts";

const SERIES_BY_THE_WRITER = 4;
const WRITER = "Author A";
const SAMPLE_FOLDER = "Sample Comics";

const WORDS = {
  person: "Writer",
  folder: "Folder",
  series: "Series",
} as const satisfies Partial<Record<StandInKind, string>>;

/** The stand-in the library keeps for a name, read from the backend the page asks, so every surface is held to that one source. */
async function keptStandIn(
  backend: FakeBackend,
  kind: keyof typeof WORDS,
  name: string,
): Promise<string> {
  const [found] = await backend.standInNumbers([{ kind, names: [name] }]);
  const number = found?.numbers[0]?.number;
  expect(number, `the library numbers ${name}`).toBeGreaterThan(0);
  return `${WORDS[kind]} ${String(number).padStart(2, "0")}`;
}

test.describe("one stand-in for each name in Screenshot mode", () => {
  test.use({ backend: backendOn("linux") });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
    await turnOnScreenshotMode(page);
  });

  test("names a writer alike on the series page, in Details, in the search's reasons and on their own page", async ({
    page,
    backend,
  }) => {
    await page.goto(`/series/${sampleSeriesId(SERIES_BY_THE_WRITER)}`);
    const credit = page.locator("[data-credit]").getByRole("link").first();
    const writer = await keptStandIn(backend, "person", WRITER);

    await expect(credit).toHaveText(writer);

    const details = page.getByRole("button", { name: "Details", exact: true });
    if ((await details.count()) > 0) {
      await details.first().click();
    }
    await expect(page.getByRole("main")).toContainText(writer);
    await expect(page.getByRole("main")).not.toContainText(WRITER);

    await page.goto("/search");
    await page
      .getByRole("main")
      .getByRole("combobox", { name: "Search your library" })
      .or(
        page
          .getByRole("main")
          .getByRole("searchbox", { name: "Search your library" }),
      )
      .fill(WRITER);
    await expect(page.locator("[data-matched-in]").first()).toHaveText(
      `Writer: ${writer}`,
    );

    await page.goto(`/series/${sampleSeriesId(SERIES_BY_THE_WRITER)}`);
    await page.locator("[data-credit]").getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(writer);
  });

  test("names the library's folder alike in its settings and in the report's log lines", async ({
    page,
    backend,
  }) => {
    await page.goto("/settings/library");
    const folders = page.getByRole("region", { name: "Folders" });
    const folder = await keptStandIn(backend, "folder", SAMPLE_FOLDER);

    await expect(folders.getByText(folder, { exact: true })).toBeVisible();

    await page.goto("/settings/about/report");
    const included = page.getByRole("region", { name: "What’s included" });
    await included.getByRole("button", { name: "Show" }).click();

    await expect(included.getByRole("region", { name: "Log" })).toContainText(
      `found 24 books in ${folder}`,
    );
    await expect(page.locator("body")).not.toContainText(SAMPLE_FOLDER);
  });
});

test.describe("one stand-in for a missing folder in Screenshot mode", () => {
  test.use({ backend: backendMissingAShare("android") });

  test.beforeEach(async ({ page }) => {
    await serveSampleArt(page);
    await turnOnScreenshotMode(page);
  });

  test("names it alike in its notice and in Quick open", async ({
    page,
    backend,
  }) => {
    await page.goto("/");
    const folder = await keptStandIn(
      backend,
      "folder",
      MISSING_SHARE_FOLDER.folder.name,
    );

    await expect(
      page.getByText(`Omnileaf can’t open ${folder}`, { exact: true }),
    ).toBeVisible();

    await page.keyboard.press("Control+k");
    const quickOpen = page.getByRole("dialog", { name: "Quick open" });

    await expect(
      quickOpen.getByRole("option", { name: /Find the folder/u }),
    ).toContainText(folder);
    await expect(page.locator("body")).not.toContainText(
      MISSING_SHARE_FOLDER.folder.name,
    );
  });
});
