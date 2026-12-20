import { afterEach, expect, test } from "vitest";

import { clickWhenShown, describeOnEmulator } from "./app-session.ts";
import {
  PAGE_COLOUR,
  PRIVATE_NAMES,
  usePrivateLibrary,
} from "./private-library.ts";
import {
  ADD_SCREENSHOT,
  CAPTURE,
  dismissNotice,
  exportedReport,
  HELD_CAPTURE,
  openReport,
  pixelsOf,
  saveReport,
  USE_SCREENSHOT,
} from "./report-export.ts";
import { type Session, xpath } from "./webdriver.ts";

/** More than a stray antialiased pixel: a cover or a page drawn anywhere covers thousands. */
const DRAWN_PAGE_PIXELS = 200;
const SERIES = xpath(
  `//main//a[contains(@href, '/series/')][contains(., '${PRIVATE_NAMES.series}') or contains(@aria-label, '${PRIVATE_NAMES.series}')]`,
);
const BOOK = xpath(`//main//a[contains(@href, '/read/')]`);
const SEARCH = xpath("//a[normalize-space(@aria-label)='Search the library']");
const SEARCH_FIELD = "input[type=search], main input";
const TITLE_FIELD = JSON.stringify("main textarea[id$='-title']");

const DRAWN_WITHIN_MS = 10_000;
/** The reader's first-open guide tints the whole page on a phone, so its page shows its own colour only once the guide is put away. */
const READER_WITHOUT_GUIDE = `if (!location.pathname.startsWith("/read/")) return false;
if (document.querySelector("main button[aria-label='Show the controls']") === null) return false;
[...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Got it")?.click();
return document.querySelector("[role=note]") === null;`;
const SERIES_LINKED = `[...document.querySelectorAll("main a[href*='/series/']")]
  .some((link) => (link.textContent + (link.getAttribute("aria-label") ?? "")).includes(${JSON.stringify(PRIVATE_NAMES.series)}))`;
const LIBRARY_SHOWN = `return location.pathname === "/" && ${SERIES_LINKED};`;
const SERIES_PAGE_SHOWN = `return location.pathname.startsWith("/series/")
  && (document.querySelector("main h1")?.textContent ?? "").includes(${JSON.stringify(PRIVATE_NAMES.series)});`;
const SEARCH_FOUND = `return location.pathname.startsWith("/search") && ${SERIES_LINKED};`;
const EDITING = "This screen can’t be captured while you’re editing.";
/** A test that stops midway leaves capturing on, which would cover the next test's first tap. */
const END_CAPTURING = `window.releaseReportCapture?.();
const cancel = [...document.querySelectorAll("section[aria-label='Screenshot for the report'] button")]
  .find((button) => button.textContent.trim() === "Cancel");
cancel?.click();
return true;`;

const NAMES = JSON.stringify(Object.values(PRIVATE_NAMES));
const NAMES_DRAWN = `return ${NAMES}.filter((name) => document.body.innerText.includes(name));`;
const A_NAME_DRAWN = `return ${NAMES}.some((name) => document.body.innerText.includes(name));`;

async function namesDrawn(session: Session): Promise<unknown> {
  return session.run(NAMES_DRAWN);
}

async function pageColourOnScreen(session: Session): Promise<number> {
  return pixelsOf(
    session,
    await session.inNativeContext(() => session.screenshot()),
    PAGE_COLOUR,
  );
}

const SCREENS: readonly (readonly [
  string,
  (session: Session) => Promise<void>,
])[] = [
  [
    "the Library",
    async (session) => {
      await session.waitUntil(LIBRARY_SHOWN, "the Library with the series");
    },
  ],
  [
    "the series' page",
    async (session) => {
      await clickWhenShown(session, SERIES);
      await session.waitUntil(SERIES_PAGE_SHOWN, "the series' page");
    },
  ],
  [
    "the reader",
    async (session) => {
      await clickWhenShown(session, SERIES);
      await clickWhenShown(session, BOOK);
      await session.waitUntil(
        READER_WITHOUT_GUIDE,
        "the reader with its guide put away",
      );
    },
  ],
  [
    "a search for the series",
    async (session) => {
      await clickWhenShown(session, SEARCH);
      await session.waitUntil(
        `const field = document.querySelector(${JSON.stringify(SEARCH_FIELD)});
        if (field === null) return false;
        field.focus();
        return true;`,
        "the search field",
      );
      await session.run(`
        const field = document.querySelector(${JSON.stringify(SEARCH_FIELD)});
        field.value = ${JSON.stringify(PRIVATE_NAMES.series)};
        field.dispatchEvent(new Event("input", { bubbles: true }));
        return true;`);
      await session.waitUntil(SEARCH_FOUND, "the series found by the search");
    },
  ],
];

describeOnEmulator("a report picture of a private library", (appSession) => {
  usePrivateLibrary(appSession);
  afterEach(async () => {
    await appSession().run(END_CAPTURING);
  });

  test.each(SCREENS)(
    "leaves every invented name and page out of a picture of %s",
    async (_where, goTo) => {
      const session = appSession();
      await openReport(session);
      await clickWhenShown(session, ADD_SCREENSHOT);
      await session.waitFor(CAPTURE);
      await goTo(session);
      await session.waitUntil(A_NAME_DRAWN, "an invented name on screen");
      await expect
        .poll(() => pageColourOnScreen(session), { timeout: DRAWN_WITHIN_MS })
        .toBeGreaterThan(DRAWN_PAGE_PIXELS);

      expect(await session.run(HELD_CAPTURE)).toBe(true);
      await clickWhenShown(session, CAPTURE);
      await session.waitUntil(
        'return typeof window.releaseReportCapture === "function";',
        "the picture taken",
      );
      const drawnWhileTaken = await namesDrawn(session);
      expect(await session.run("return window.releaseReportCapture();")).toBe(
        true,
      );
      await clickWhenShown(session, USE_SCREENSHOT);
      const archive = exportedReport(await saveReport(session, "zip"));

      expect(drawnWhileTaken).toEqual([]);
      expect(await pixelsOf(session, archive.screenshot, PAGE_COLOUR)).toBe(0);
    },
  );

  test("refuses to picture Edit details and keeps what was typed", async () => {
    const session = appSession();
    await openReport(session);
    await clickWhenShown(session, ADD_SCREENSHOT);
    await session.waitFor(CAPTURE);
    await clickWhenShown(session, SERIES);
    await clickWhenShown(
      session,
      xpath(`//button[@aria-label='More for ${PRIVATE_NAMES.series}']`),
    );
    await clickWhenShown(
      session,
      xpath("//*[@role='menuitem'][normalize-space()='Edit details…']"),
    );
    await session.waitUntil(
      `const title = document.querySelector(${TITLE_FIELD});
      if (title === null) return false;
      title.value = "A title being typed";
      title.dispatchEvent(new Event("input", { bubbles: true }));
      return true;`,
      "the title field",
    );

    await clickWhenShown(session, CAPTURE);

    await session.waitFor(xpath(`//*[normalize-space()='${EDITING}']`));
    expect(
      await session.run(`return location.pathname.endsWith("/edit")
        && document.querySelector(${TITLE_FIELD})?.value === "A title being typed";`),
    ).toBe(true);
    await dismissNotice(session, EDITING);
  });
});
