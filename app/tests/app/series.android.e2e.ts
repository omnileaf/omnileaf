import { expect, test } from "vitest";

import { describeOnEmulator } from "./app-session.ts";
import { useSampleLibraryFromFiles } from "./files-sample-library.ts";
import { xpath } from "./webdriver.ts";

const FIRST_SERIES_COVER = xpath(
  "//ul[@aria-label='Series']//a[.//*[normalize-space()='Sample Series 01']]",
);
const SERIES_PAGE_HEADING = xpath("//main[.//a[@data-back-link]]//h1");
const VOLUME_COVERS = "//ul[@aria-label='Volumes']/li";
const SCROLL_TO_THE_BOOKS = `const books = document.querySelector("ul[aria-label='Volumes']");
if (books === null) { return false; }
books.scrollIntoView({ block: "start" });
return true;`;

describeOnEmulator("series", (appSession) => {
  async function openFirstSeries(): Promise<string> {
    await (await appSession().waitFor(FIRST_SERIES_COVER)).click();
    return (await appSession().waitFor(SERIES_PAGE_HEADING)).text();
  }

  useSampleLibraryFromFiles(appSession);

  test("shows the newly imported volumes in order after picking a folder in Files", async () => {
    const heading = await openFirstSeries();

    expect(heading).toBe("Sample Series 01");
    await appSession().waitUntil(
      SCROLL_TO_THE_BOOKS,
      "the volumes list scrolled into view",
    );
    for (const position of [1, 2, 3]) {
      const cover = `${VOLUME_COVERS}[${String(position)}]//a[@data-book-link]`;
      const title = `Volume ${String(position)}`;
      await appSession().waitFor(
        xpath(`${cover}//span[normalize-space()='${title}']`),
      );
      const badge = await appSession().waitFor(
        xpath(`${cover}//*[@data-slot='badge' and @aria-hidden='true']`),
      );
      expect(await badge.text()).toBe("New");
    }
  });
});
