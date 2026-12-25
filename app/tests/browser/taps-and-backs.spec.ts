import type { Page } from "@playwright/test";

import type { FakeBackend } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  test,
  viewportOf,
} from "./fixtures.ts";

const LIBRARY_URL = "/";
const OUTSIDE_THE_APP = "about:blank";

/** Holds back what the About page loads, so a move to it stays under way until a test lets it go on. */
class AboutLoad {
  #held = Promise.withResolvers<undefined>();
  isAsked = false;

  hold(): void {
    this.#held = Promise.withResolvers<undefined>();
    this.isAsked = false;
  }

  letGo(): void {
    this.#held.resolve(undefined);
  }

  readonly whatsNew: FakeBackend["whatsNew"] = async () => {
    this.isAsked = true;
    await this.#held.promise;
    return DEFAULT_BACKEND.whatsNew();
  };
}

const about = new AboutLoad();

test.use({ backend: { ...DEFAULT_BACKEND, whatsNew: about.whatsNew } });

test.beforeEach(() => {
  about.hold();
});

type Step = "back" | { readonly tab: string } | { readonly link: string };

/** Makes every tap and Back in the task that hears of the one before, so the app is still acting on that one. WebKit takes two steps through history asked for in one task as a single step, so a step is always let arrive first. */
async function atOnce(page: Page, steps: readonly Step[]): Promise<void> {
  await page.evaluate(async (asked) => {
    const stepArrives = (): Promise<unknown> =>
      new Promise((resolve) => {
        addEventListener("popstate", resolve, { once: true });
      });
    const go = history.go.bind(history);
    let arriving: Promise<unknown> | undefined;
    const stepBy = (delta?: number): void => {
      arriving = stepArrives();
      go(delta);
    };
    history.go = stepBy;
    const tapIn = (scope: string, name: string): void => {
      [...document.querySelectorAll<HTMLAnchorElement>(`${scope} a`)]
        .find((link) => link.textContent.trim().startsWith(name))
        ?.click();
    };
    for (const step of asked) {
      await arriving;
      arriving = undefined;
      if (step === "back") {
        stepBy(-1);
      } else if ("tab" in step) {
        tapIn("nav[aria-label='Main']", step.tab);
      } else {
        tapIn("main", step.link);
      }
    }
    history.go = go;
  }, steps);
}

async function openTab(page: Page, label: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: label })
    .click();
}

async function expectPage(page: Page, title: string): Promise<void> {
  await expect(
    page.getByRole("heading", { level: 1, name: title, exact: true }),
  ).toBeVisible();
}

/** Outlives the frame a link's own move could still be waiting for. */
async function expectToStayOn(page: Page, url: string): Promise<void> {
  await expect(page).toHaveURL(url);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setTimeout(resolve, 0);
          });
        });
      }),
  );
  await expect(page).toHaveURL(url);
}

function showsSettingsSectionsBeside(page: Page): boolean {
  return viewportOf(page).width >= EXPANDED_MIN_WIDTH;
}

async function openSettings(page: Page): Promise<void> {
  await page.goto(LIBRARY_URL);
  await expectPage(page, "Library");
  await openTab(page, "Settings");
  await expectPage(
    page,
    showsSettingsSectionsBeside(page) ? "General" : "Settings",
  );
}

async function openGeneral(page: Page): Promise<void> {
  await openSettings(page);
  if (!showsSettingsSectionsBeside(page)) {
    await page.getByRole("main").getByRole("link", { name: "General" }).click();
    await expectPage(page, "General");
  }
}

for (const tab of ["Settings", "History", "Browse"]) {
  test(`goes back to Library when Back follows a tap on ${tab} at once`, async ({
    page,
  }) => {
    await openGeneral(page);

    await atOnce(page, [{ tab }, "back"]);

    await expectToStayOn(page, LIBRARY_URL);
    await expectPage(page, "Library");
  });
}

test("goes back to Library when Back follows a tap from one section to another at once", async ({
  page,
}) => {
  await page.goto(LIBRARY_URL);
  await openTab(page, "Browse");
  await expectPage(page, "Browse");

  await atOnce(page, [{ tab: "History" }, "back"]);

  await expectToStayOn(page, LIBRARY_URL);
  await expectPage(page, "Library");
});

test("opens the section tapped at once after Back", async ({ page }) => {
  await openGeneral(page);

  await atOnce(page, ["back", { tab: "History" }]);

  await expectPage(page, "History");
  await page.goBack();
  await expectToStayOn(page, LIBRARY_URL);
});

test("opens the section tapped while another page is still loading, and keeps back going up", async ({
  page,
}) => {
  await openSettings(page);
  await atOnce(page, [{ link: "About" }]);
  await expect.poll(() => about.isAsked).toBe(true);

  await openTab(page, "History");

  await expectPage(page, "History");
  about.letGo();
  await expectToStayOn(page, "/history");
  await page.goBack();
  await expectToStayOn(page, LIBRARY_URL);
  await expectPage(page, "Library");
});

test("opens Library tapped while another page is still loading, with nothing left to go back to", async ({
  page,
}) => {
  await openSettings(page);
  await atOnce(page, [{ link: "About" }]);
  await expect.poll(() => about.isAsked).toBe(true);

  await openTab(page, "Library");

  await expectPage(page, "Library");
  about.letGo();
  await expectToStayOn(page, LIBRARY_URL);
  await page.goBack();
  await expect(page).toHaveURL(OUTSIDE_THE_APP);
});

test("goes back while another page is still loading, and a section tapped then opens", async ({
  page,
}) => {
  await openSettings(page);
  await atOnce(page, [{ link: "About" }]);
  await expect.poll(() => about.isAsked).toBe(true);

  await atOnce(page, ["back", { tab: "Browse" }]);

  await expectPage(page, "Browse");
  about.letGo();
  await expectToStayOn(page, "/browse");
  await page.goBack();
  await expectToStayOn(page, LIBRARY_URL);
});
