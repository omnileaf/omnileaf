import type { Page } from "@playwright/test";

import type { SwipeEdge } from "../../src/lib/ipc/bindings.ts";
import {
  sampleBookId,
  sampleSeriesId,
} from "../../src/lib/sample-library/sample-library.ts";
import { BackSwipes } from "./back-swipe.ts";
import { sampleLibraryOn } from "./screens.ts";
import {
  boxOf,
  DEFAULT_BACKEND,
  EXPANDED_MIN_WIDTH,
  expect,
  fakeAppInfo,
  MEDIUM_MIN_WIDTH,
  settle,
  test,
  tokenColour,
  viewportOf,
} from "./fixtures.ts";
import { pressControl } from "./reader-book.ts";

const NESTED_URL = "/settings/privacy/screenshot-mode";
const PARENT_URL = "/settings/privacy";
const NESTED_TITLE = "Screenshot mode";
const PARENT_TITLE = "Privacy and security";
const SHORT_VIEWPORT_HEIGHT = 200;
const LANGUAGE_KEY = "omnileaf.language";
const PSEUDO_LOCALE = "en-XA";
const PSEUDO_LOCALE_MARK = "⟦";
const PHONE = { width: 390, height: 844 };
const CREDITED_SERIES = `/series/${sampleSeriesId(4)}`;
const CREDITED_TITLE = "Sample Series 04";
const CREDITED_BOOK = `/read/${sampleBookId(4, 3)}`;

const backSwipes = new BackSwipes();
const allowedEdges: (SwipeEdge | null)[] = [];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    appInfo: () => fakeAppInfo("ios"),
    watchBackSwipes: backSwipes.watch,
    allowBackSwipe: (edge) => {
      allowedEdges.push(edge);
      return null;
    },
  },
});

test.beforeEach(() => {
  backSwipes.forget();
  allowedEdges.length = 0;
});

function lastAllowedEdge(): SwipeEdge | null | undefined {
  return allowedEdges.at(-1);
}

async function acrossScreen(page: Page, share: number): Promise<number> {
  const screen = await boxOf(page.getByRole("main"));
  return (share * screen.width) / viewportOf(page).width;
}

function heading(page: Page, title: string) {
  return page.getByRole("heading", { level: 1, name: title });
}

function previousScreen(page: Page) {
  return page.locator("[data-previous-screen] > div").first();
}

function dimming(page: Page) {
  return page.locator("[data-previous-screen] > div").last();
}

async function openNestedScreen(
  page: Page,
  direction: "ltr" | "rtl" = "ltr",
): Promise<void> {
  await page.goto(PARENT_URL);
  await expect(heading(page, PARENT_TITLE)).toBeVisible();
  await page.evaluate((dir) => {
    document.documentElement.dir = dir;
  }, direction);
  await page
    .getByRole("main")
    .getByRole("link", { name: NESTED_TITLE })
    .click();
  await expect(heading(page, NESTED_TITLE)).toBeVisible();
}

test("lets a swipe from the left edge go back from a nested screen", async ({
  page,
}) => {
  await openNestedScreen(page);

  await expect.poll(lastAllowedEdge).toBe("left");
});

test.describe("while the phone has yet to answer", () => {
  let answered = Promise.withResolvers<null>();

  test.beforeEach(() => {
    answered = Promise.withResolvers<null>();
  });

  test.use({
    backend: {
      ...DEFAULT_BACKEND,
      appInfo: () => fakeAppInfo("ios"),
      watchBackSwipes: backSwipes.watch,
      allowBackSwipe: (edge) => {
        allowedEdges.push(edge);
        return answered.promise;
      },
    },
  });

  test("says an edge is allowed only once the phone follows it", async ({
    page,
  }) => {
    const root = page.locator("html");
    await page.goto(NESTED_URL);
    await expect.poll(lastAllowedEdge).toBe("left");
    await expect(root).not.toHaveAttribute("data-back-swipe");

    answered.resolve(null);

    await expect(root).toHaveAttribute("data-back-swipe", "left");
  });
});

test("lets a swipe from the right edge go back in right-to-left layouts", async ({
  page,
}) => {
  await openNestedScreen(page, "rtl");

  await expect.poll(lastAllowedEdge).toBe("right");
});

test("lets a swipe from the left edge go back from search to the library on an iPhone", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width >= MEDIUM_MIN_WIDTH,
    "the bottom field is the iPhone's",
  );
  await page.goto("/search");
  await expect.poll(lastAllowedEdge).toBe("left");

  await backSwipes.send(
    { kind: "moved", progress: 0.7 },
    { kind: "released", progress: 0.7, velocity: 0 },
  );

  await expect(page).toHaveURL(/\/$/);
});

test("lets no swipe go back from a top-level section", async ({ page }) => {
  await page.goto("/history");

  await expect(heading(page, "History")).toBeVisible();
  await expect.poll(lastAllowedEdge).toBeNull();
});

test("lets no swipe go back where the sections are listed beside and no back arrow shows", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width < EXPANDED_MIN_WIDTH,
    "the sections are listed beside only on wide screens",
  );
  await page.goto("/settings/general");

  await expect(heading(page, "General")).toBeVisible();
  await expect.poll(lastAllowedEdge).toBeNull();
});

test("moves the screen with the finger and brings the previous one in from behind", async ({
  page,
}) => {
  await openNestedScreen(page);
  const start = await boxOf(page.getByRole("main"));

  await backSwipes.send({
    kind: "moved",
    progress: await acrossScreen(page, 0.5),
  });

  await expect
    .poll(async () => (await boxOf(page.getByRole("main"))).x - start.x)
    .toBeCloseTo(start.width * 0.5, 0);
  await expect(previousScreen(page)).toContainText(PARENT_TITLE);
  expect((await boxOf(previousScreen(page))).x - start.x).toBeCloseTo(
    -start.width * 0.1,
    0,
  );
  await expect(dimming(page)).toHaveCSS("opacity", "0.125");
  await expect(dimming(page)).toHaveCSS(
    "background-color",
    await tokenColour(page, "--native-color-scrim"),
  );
});

test("moves both screens the other way in right-to-left layouts", async ({
  page,
}) => {
  await openNestedScreen(page, "rtl");
  const start = await boxOf(page.getByRole("main"));

  await backSwipes.send({
    kind: "moved",
    progress: await acrossScreen(page, 0.5),
  });

  await expect
    .poll(async () => (await boxOf(page.getByRole("main"))).x - start.x)
    .toBeCloseTo(-start.width * 0.5, 0);
  expect((await boxOf(previousScreen(page))).x - start.x).toBeCloseTo(
    start.width * 0.1,
    0,
  );
});

test("keeps the screen under the finger where the navigation sits beside it", async ({
  page,
}) => {
  await openNestedScreen(page);
  const start = await boxOf(page.getByRole("main"));

  await backSwipes.send({ kind: "moved", progress: 0.25 });

  await expect
    .poll(async () => (await boxOf(page.getByRole("main"))).x - start.x)
    .toBeCloseTo(viewportOf(page).width * 0.25, 0);
});

test("goes back once the screen is past halfway, however wide the navigation beside it", async ({
  page,
}) => {
  await openNestedScreen(page);
  const pastHalfway = await acrossScreen(page, 0.55);

  await backSwipes.send(
    { kind: "moved", progress: pastHalfway },
    { kind: "released", progress: pastHalfway, velocity: 0 },
  );

  await expect(page).toHaveURL(PARENT_URL);
});

test("goes back once let go past halfway", async ({ page }) => {
  await openNestedScreen(page);

  await backSwipes.send(
    { kind: "moved", progress: 0.7 },
    { kind: "released", progress: 0.7, velocity: 0 },
  );

  await expect(page).toHaveURL(PARENT_URL);
  await expect(heading(page, PARENT_TITLE)).toBeVisible();
  await expect(previousScreen(page)).toHaveCount(0);
});

test("puts the focus on the heading of the screen it went back to", async ({
  page,
}) => {
  await openNestedScreen(page);

  await backSwipes.send(
    { kind: "moved", progress: 0.7 },
    { kind: "released", progress: 0.7, velocity: 0 },
  );

  await expect(heading(page, PARENT_TITLE)).toBeFocused();
});

test("shows the screen it went back to scrolled as it was during the swipe", async ({
  page,
}) => {
  await page.setViewportSize({
    width: viewportOf(page).width,
    height: SHORT_VIEWPORT_HEIGHT,
  });
  await page.goto(PARENT_URL);
  await expect(heading(page, PARENT_TITLE)).toBeVisible();
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = main.scrollHeight;
  });
  await page
    .getByRole("main")
    .getByRole("link", { name: NESTED_TITLE })
    .dispatchEvent("click");
  await expect(heading(page, NESTED_TITLE)).toBeVisible();
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = 0;
  });

  await backSwipes.send({ kind: "moved", progress: 0.7 });
  const shownWhileSwiping = await previousScreen(page)
    .locator(".contents > div")
    .evaluate((copy) => copy.scrollTop);
  await backSwipes.send({ kind: "released", progress: 0.7, velocity: 0 });

  await expect(heading(page, PARENT_TITLE)).toBeVisible();
  expect(shownWhileSwiping).toBeGreaterThan(0);
  await expect
    .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
    .toBe(shownWhileSwiping);
});

test("keeps the screen it went back to scrolled past the heading it focuses", async ({
  page,
}) => {
  await page.setViewportSize({
    width: viewportOf(page).width,
    height: SHORT_VIEWPORT_HEIGHT,
  });
  await page.goto(PARENT_URL);
  await expect(heading(page, PARENT_TITLE)).toBeVisible();
  const title = await boxOf(heading(page, PARENT_TITLE));
  await page.getByRole("main").evaluate((main) => {
    main.scrollTop = main.scrollHeight;
  });
  await page
    .getByRole("main")
    .getByRole("link", { name: NESTED_TITLE })
    .dispatchEvent("click");
  await expect(heading(page, NESTED_TITLE)).toBeVisible();

  await backSwipes.send({ kind: "moved", progress: 0.7 });
  const shownWhileSwiping = await previousScreen(page)
    .locator(".contents > div")
    .evaluate((copy) => copy.scrollTop);
  await backSwipes.send({ kind: "released", progress: 0.7, velocity: 0 });

  await expect(heading(page, PARENT_TITLE)).toBeFocused();
  expect(shownWhileSwiping).toBeGreaterThan(title.y + title.height);
  await expect
    .poll(() => page.getByRole("main").evaluate((main) => main.scrollTop))
    .toBe(shownWhileSwiping);
});

test("shows no screen in a language the app has since left", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "General is listed beside Language on wide screens, so no back arrow shows",
  );
  await page.addInitScript(
    ({ key, locale }) => {
      if (window.sessionStorage.getItem("seeded") === null) {
        window.sessionStorage.setItem("seeded", "yes");
        window.localStorage.setItem(key, locale);
      }
    },
    { key: LANGUAGE_KEY, locale: PSEUDO_LOCALE },
  );
  await page.goto("/settings/general");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    PSEUDO_LOCALE_MARK,
  );
  await page.locator('main a[href="/settings/general/language"]').click();
  await expect(page).toHaveURL("/settings/general/language");

  await page.getByRole("radio", { name: "English", exact: true }).click();
  await expect(heading(page, "Language")).toBeVisible();
  await backSwipes.send({ kind: "moved", progress: 0.5 });

  await expect(page.locator("[data-previous-screen]")).toBeAttached();
  await expect(previousScreen(page)).not.toContainText(PSEUDO_LOCALE_MARK);
});

test("shows no screen with a switch turned since it was left", async ({
  page,
}) => {
  await openNestedScreen(page);

  await page.getByRole("main").getByRole("switch").first().click();
  await backSwipes.send({ kind: "moved", progress: 0.5 });

  await expect(page.locator("[data-previous-screen]")).toBeAttached();
  await expect(previousScreen(page)).not.toContainText(/Screenshot mode\s*Off/);
});

test("shows no screen with a choice made since it was left", async ({
  page,
}) => {
  test.skip(
    viewportOf(page).width >= EXPANDED_MIN_WIDTH,
    "the sections are listed beside Privacy on wide screens, so no back arrow shows",
  );
  await page.goto("/settings");
  await page
    .getByRole("main")
    .getByRole("link", { name: /^Appearance/ })
    .click();
  await expect(heading(page, "Appearance")).toBeVisible();

  await page.getByRole("radio", { name: "Dark" }).click();
  await backSwipes.send({ kind: "moved", progress: 0.5 });

  await expect(page.locator("[data-previous-screen]")).toBeAttached();
  await expect(previousScreen(page)).not.toContainText("Follows the system");
});

test("still finishes the swipe when the screen stops moving part way", async ({
  page,
}) => {
  await openNestedScreen(page);
  await backSwipes.send({ kind: "moved", progress: 0.3 });

  const settling = await page.getByRole("main").evaluateHandle((main) => {
    const earlier = new Set(main.getAnimations());
    const cancelled = new Promise<void>((resolve) => {
      const watch = new MutationObserver(() => {
        const settles = main
          .getAnimations()
          .filter((animation) => !earlier.has(animation));
        if (settles.length === 0) {
          return;
        }
        watch.disconnect();
        for (const settle of settles) {
          settle.cancel();
        }
        resolve();
      });
      watch.observe(main, { attributes: true });
    });
    return { cancelled };
  });
  await backSwipes.send({ kind: "released", progress: 0.3, velocity: 0 });
  await settling.evaluate(({ cancelled }) => cancelled);

  await expect(previousScreen(page)).toHaveCount(0);
});

test("goes back on a flick before halfway", async ({ page }) => {
  await openNestedScreen(page);

  await backSwipes.send(
    { kind: "moved", progress: 0.2 },
    { kind: "released", progress: 0.2, velocity: 2 },
  );

  await expect(page).toHaveURL(PARENT_URL);
});

test("springs back when let go before halfway", async ({ page }) => {
  await openNestedScreen(page);
  const start = await boxOf(page.getByRole("main"));

  await backSwipes.send(
    { kind: "moved", progress: 0.3 },
    { kind: "released", progress: 0.3, velocity: 0 },
  );

  await expect(previousScreen(page)).toHaveCount(0);
  await settle(page.getByRole("main"));
  expect((await boxOf(page.getByRole("main"))).x).toBe(start.x);
  await expect(page).toHaveURL(NESTED_URL);
});

test("finishes in 350 ms with the app's iOS easing", async ({ page }) => {
  await openNestedScreen(page);
  await backSwipes.send({ kind: "moved", progress: 0.3 });

  await backSwipes.send({ kind: "released", progress: 0.3, velocity: 0 });

  const main = page.getByRole("main");
  await expect(main).toHaveCSS("transition-duration", "0.35s");
  await expect(main).toHaveCSS(
    "transition-timing-function",
    "cubic-bezier(0.32, 0.72, 0, 1)",
  );
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("still follows the finger but leaves the previous screen in place", async ({
    page,
  }) => {
    await openNestedScreen(page);
    const start = await boxOf(page.getByRole("main"));

    await backSwipes.send({
      kind: "moved",
      progress: await acrossScreen(page, 0.4),
    });

    await expect
      .poll(async () => (await boxOf(page.getByRole("main"))).x - start.x)
      .toBeCloseTo(start.width * 0.4, 0);
    expect((await boxOf(previousScreen(page))).x).toBeCloseTo(start.x, 0);
  });

  test("finishes in 200 ms without the spring", async ({ page }) => {
    await openNestedScreen(page);
    await backSwipes.send({ kind: "moved", progress: 0.3 });

    await backSwipes.send({ kind: "released", progress: 0.3, velocity: 0 });

    const main = page.getByRole("main");
    await expect(main).toHaveCSS("transition-duration", "0.2s");
    await expect(main).toHaveCSS("transition-timing-function", "ease-out");
  });
});

test.describe("a screen whose way back is not above it", () => {
  test.use({
    backend: {
      ...sampleLibraryOn("ios"),
      watchBackSwipes: backSwipes.watch,
      allowBackSwipe: (edge) => {
        allowedEdges.push(edge);
        return null;
      },
    },
  });

  async function followLink(page: Page, href: string): Promise<void> {
    await page.evaluate((to) => {
      const link = document.createElement("a");
      link.href = to;
      document.body.append(link);
      link.click();
      link.remove();
    }, href);
    await expect(page).toHaveURL(href);
  }

  async function openFromScreen(page: Page, href: string): Promise<void> {
    await page.getByRole("main").locator(`a[href^="${href}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(href));
  }

  test("shows the Library behind a series opened from it", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(heading(page, "Library")).toBeVisible();
    await openFromScreen(page, "/series/");
    await expect.poll(lastAllowedEdge).toBe("left");

    await backSwipes.send({ kind: "moved", progress: 0.5 });

    await expect(previousScreen(page).locator("h1").first()).toHaveText(
      "Library",
    );
  });

  test("shows the Library behind a series come back to from the reader", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(heading(page, "Library")).toBeVisible();
    await followLink(page, CREDITED_SERIES);
    await followLink(page, CREDITED_BOOK);
    await pressControl(
      page.getByRole("link", {
        name: `Back to ${CREDITED_TITLE}`,
        exact: true,
      }),
    );
    await expect(heading(page, CREDITED_TITLE)).toBeVisible();
    await expect.poll(lastAllowedEdge).toBe("left");

    await backSwipes.send({ kind: "moved", progress: 0.5 });

    await expect(previousScreen(page).locator("h1").first()).toHaveText(
      "Library",
    );
  });

  test("shows the series behind a creator opened from it", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(CREDITED_SERIES);
    await expect(heading(page, CREDITED_TITLE)).toBeVisible();
    await openFromScreen(page, "/creator/");
    await expect.poll(lastAllowedEdge).toBe("left");

    await backSwipes.send({ kind: "moved", progress: 0.5 });

    await expect(previousScreen(page).locator("h1").first()).toHaveText(
      CREDITED_TITLE,
    );
  });
});
