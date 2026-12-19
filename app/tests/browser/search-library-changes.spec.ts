import type { Platform } from "../../src/lib/ipc/bindings.ts";
import {
  sampleBackend,
  scenarioFrom,
} from "../../src/lib/sample-library/sample-backend.ts";
import { sampleSeriesId } from "../../src/lib/sample-library/sample-library.ts";
import { emitFakeEvent, type FakeBackend } from "./fake-backend.ts";
import { expect, fakeAppInfo, test } from "./fixtures.ts";

const emitted: { readonly event: string; readonly payload: unknown }[] = [];
const sample = sampleBackend(
  scenarioFrom(new URLSearchParams({ search: "harbour" })),
  { emit: (event, payload) => emitted.push({ event, payload }) },
);

function sampleListingChapterTitles(platform: Platform): FakeBackend {
  return { ...sample, appInfo: () => fakeAppInfo(platform) };
}

test.use({ backend: sampleListingChapterTitles("macos") });

test(
  "leaves a chapter of a series Screenshot mode hides once the library says it changed",
  { tag: "@native" },
  async ({ page, platform }) => {
    test.skip(
      platform === "ios",
      "chapter titles are listed on Android phones and macOS",
    );
    await sample.setScreenshotMode(false);
    await sample.editSeriesDetails(sampleSeriesId(4), {
      title: null,
      people: null,
      tags: null,
      summary: null,
      isMarkedAdult: true,
    });
    await page.goto("/search");
    await page.getByLabel("Search your library").first().fill("harbour");
    await expect(page.getByText("Chapter titles · 2")).toBeVisible();
    emitted.length = 0;

    await sample.setScreenshotMode(true);
    for (const { event, payload } of emitted) {
      await emitFakeEvent(page, event, payload);
    }

    await expect(page.getByText("Chapter titles · 1")).toBeVisible();
  },
);
