import type { CDPSession, Locator, Page } from "@playwright/test";

import type { LibrarySearch, Platform } from "../../src/lib/ipc/bindings.ts";

import { commandsAsked } from "./fake-backend.ts";
import {
  DEFAULT_BACKEND,
  expect,
  LARGEST_TEXT_SCALE,
  setTextScale,
  test,
} from "./fixtures.ts";
import { foundByTitle } from "./found-series.ts";
import { sampleSeries } from "./series-catalog.ts";

type Condition = "Unread" | "Started" | "Finished";

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const ANIMATIONS_PREFERENCE = "omnileaf.animationsStill";
const [FIRST, SECOND] = sampleSeries(2);
const FIRST_TITLE = "Sample Series 0001";
const SECOND_TITLE = "Sample Series 0002";
if (FIRST === undefined || SECOND === undefined) {
  throw new Error("the sample catalog lacks two series");
}

let asked: string[];

test.use({
  backend: {
    ...DEFAULT_BACKEND,
    librarySearch: (_after, search: LibrarySearch) => {
      asked.push(search.text);
      return { series: foundByTitle([FIRST]), next: null };
    },
  },
});

test.beforeEach(() => {
  asked = [];
});

const PLACEMENTS = [
  ["inside an iPhone's field", "ios"],
  ["inside an Android phone's field", "android"],
  ["in a row under a narrow window's field", "linux"],
] as const satisfies readonly (readonly [string, Platform])[];

function searchField(page: Page): Locator {
  return page.getByLabel("Search your library", { exact: true });
}

function removeButton(page: Page, condition: Condition): Locator {
  return page.getByRole("button", { name: `Remove the ${condition} filter` });
}

function chip(page: Page, condition: Condition): Locator {
  return page
    .locator("[data-condition-reflow]")
    .filter({ hasText: new RegExp(`^\\s*${condition}`, "u") });
}

async function openSearch(page: Page, address = "/search"): Promise<Locator> {
  await page.goto(address);
  const field = searchField(page);
  await expect(field).toBeVisible();
  return field;
}

/** Opens a search already narrowed twice, whose filters are therefore drawn in place. */
async function openFilteredSearch(page: Page): Promise<Locator> {
  const field = await openSearch(page, "/search?q=unread%20started%20harbour");
  await expect(removeButton(page, "Started")).toBeVisible();
  await field.focus();
  return field;
}

/** Counts what an element is moved by and faded by, at the moment it is asked. */
function motionOf(target: Locator): Promise<{ moves: number; fades: number }> {
  return target.evaluate((node) => {
    const frames = node
      .getAnimations()
      .flatMap((animation) =>
        animation.effect instanceof KeyframeEffect
          ? [animation.effect.getKeyframes()]
          : [],
      );
    return {
      moves: frames.filter((all) =>
        all.some(
          (frame) =>
            frame.translate !== undefined || frame.textIndent !== undefined,
        ),
      ).length,
      fades: frames.filter((all) =>
        all.some((frame) => frame.opacity !== undefined),
      ).length,
    };
  });
}

function leftOf(target: Locator): Promise<number> {
  return target.evaluate((node) => node.getBoundingClientRect().left);
}

/** Where the field starts drawing its words, which slide inside its box. */
function wordsStart(field: Locator): Promise<number> {
  return field.evaluate(
    (input) =>
      input.getBoundingClientRect().left +
      Number.parseFloat(getComputedStyle(input).textIndent),
  );
}

/** How far the page and the search field could be scrolled sideways to what is drawn in them. */
function sidewaysSpill(page: Page): Promise<number[]> {
  return page
    .locator("main, [data-slot='input-group']")
    .evaluateAll((boxes) =>
      boxes.map((box) => box.scrollWidth - box.clientWidth),
    );
}

const STILL = { moves: 0, fades: 0 };

/** Leaves every chip where its movement starts, so a test can look at it for as long as it needs. */
async function holdMovement(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const animate = Object.getOwnPropertyDescriptors(Element.prototype).animate
      .value;
    if (animate === undefined) {
      throw new Error("Web Animations are unavailable");
    }
    Element.prototype.animate = function (keyframes, options) {
      const animation = animate.call(this, keyframes, options);
      if (this.matches("[data-condition-reflow]")) {
        animation.pause();
      }
      return animation;
    };
  });
}

/** Says what an input method says while its word is unfinished, leaving `value` in the field with the caret at `caret`. */
async function compose(
  field: Locator,
  value: string,
  caret = value.length,
): Promise<void> {
  await field.evaluate(
    (input: HTMLInputElement, [typed, at]) => {
      input.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      input.value = typed;
      input.setSelectionRange(at, at);
      input.dispatchEvent(
        new InputEvent("input", { bubbles: true, isComposing: true }),
      );
    },
    [value, caret] as const,
  );
}

function finishComposing(field: Locator): Promise<void> {
  return field.dispatchEvent("compositionend");
}

function selectionOf(field: Locator): Promise<unknown[]> {
  return field.evaluate((input: HTMLInputElement) => [
    input.selectionStart,
    input.selectionEnd,
    input.selectionDirection,
  ]);
}

async function watchFocusAndComposition(field: Locator): Promise<void> {
  await field.evaluate((input: HTMLInputElement) => {
    for (const ending of ["focusout", "compositionend"]) {
      input.addEventListener(ending, () => {
        input.dataset.interrupted = ending;
      });
    }
  });
}

async function inputMethodOf(page: Page): Promise<{
  compose(text: string): Promise<void>;
  commit(text: string): Promise<void>;
}> {
  const session: CDPSession = await page.context().newCDPSession(page);
  return {
    compose: async (text) => {
      await session.send("Input.imeSetComposition", {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    },
    commit: async (text) => {
      await session.send("Input.insertText", { text });
    },
  };
}

for (const [place, platform] of PLACEMENTS) {
  test.describe(`with its filters ${place}`, () => {
    test.use({ platform, viewport: PHONE });

    test("takes no filter word out of a word still being composed, and holds the field still", async ({
      page,
    }) => {
      const field = await openSearch(page);
      await field.fill("harbour");
      const before = await field.boundingBox();

      await compose(field, "unread harbour", 7);

      await expect(field).toHaveValue("unread harbour");
      await expect(field).toBeFocused();
      expect(await selectionOf(field)).toEqual([7, 7, expect.anything()]);
      await expect(removeButton(page, "Unread")).toHaveCount(0);
      expect(await field.boundingBox()).toEqual(before);
    });

    test("takes the filter word out once composing ends, with the caret left where it was", async ({
      page,
    }) => {
      const field = await openSearch(page);
      await field.fill("harbour gate");

      await compose(field, "harbour unread gate", 15);
      await finishComposing(field);

      await expect(removeButton(page, "Unread")).toBeVisible();
      await expect(field).toHaveValue("harbour gate");
      await expect(field).toBeFocused();
      await page.keyboard.press("X");
      await expect(field).toHaveValue("harbour Xgate");
    });

    test("searches for the words as they are composed", async ({ page }) => {
      const field = await openSearch(page);

      await compose(field, "harb");

      await expect.poll(() => asked).toContain("harb");
    });

    test("keeps the text, focus and caret of an input method's words through a filter's removal", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "Chromium input protocol");
      const field = await openSearch(page);
      await field.fill("unread harbour");
      await expect(removeButton(page, "Unread")).toBeVisible();
      await field.evaluate((input: HTMLInputElement) => {
        input.setSelectionRange(0, 0);
      });
      await watchFocusAndComposition(field);
      const inputMethod = await inputMethodOf(page);
      await inputMethod.compose("finished ");
      await expect(field).toHaveValue("finished harbour");

      await removeButton(page, "Unread").click();

      await expect(removeButton(page, "Unread")).toHaveCount(0);
      await expect(field).toBeFocused();
      await expect(field).not.toHaveAttribute("data-interrupted");
      await expect(field).toHaveValue("finished harbour");
      await expect(removeButton(page, "Finished")).toHaveCount(0);
      await inputMethod.commit("finished ");
      await expect(removeButton(page, "Finished")).toBeVisible();
      await expect(field).toHaveValue("harbour");
      await page.keyboard.press("X");
      await expect(field).toHaveValue("Xharbour");
    });

    test("clears words still being composed and takes new ones", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "Chromium input protocol");
      const field = await openSearch(page);
      await field.focus();
      const inputMethod = await inputMethodOf(page);
      await inputMethod.compose("harb");
      await expect(field).toHaveValue("harb");

      await page.getByRole("button", { name: "Clear", exact: true }).click();

      await expect(field).toHaveValue("");
      await expect(field).toBeFocused();
      await inputMethod.compose("gate");
      await inputMethod.commit("gate");
      await expect(field).toHaveValue("gate");
      await inputMethod.commit(" unread ");
      await expect(removeButton(page, "Unread")).toBeVisible();
      await expect(field).toHaveValue("gate ");
    });

    test.describe("while results are loading", () => {
      let answers: PromiseWithResolvers<void>;

      test.use({
        backend: {
          ...DEFAULT_BACKEND,
          librarySearch: async (_after, search: LibrarySearch) => {
            const isNarrowed = search.filter.unread === "only";
            if (isNarrowed) {
              await answers.promise;
            }
            return {
              series: foundByTitle([isNarrowed ? SECOND : FIRST]),
              next: null,
            };
          },
        },
      });

      test.beforeEach(() => {
        answers = Promise.withResolvers();
      });

      test.afterEach(() => {
        answers.resolve();
      });

      for (const press of ["click", "tap"] as const) {
        test(`keeps focus and the selected letters when a ${press} removes a filter`, async ({
          page,
          hasTouch,
        }) => {
          test.skip(press === "tap" && !hasTouch, "touch screens only");
          const field = await openSearch(page);
          await field.fill("unread harbour");
          await expect(removeButton(page, "Unread")).toBeVisible();
          await field.evaluate((input: HTMLInputElement) => {
            input.setSelectionRange(1, 5, "backward");
          });
          await watchFocusAndComposition(field);

          await removeButton(page, "Unread")[press]();

          await expect(removeButton(page, "Unread")).toHaveCount(0);
          await expect(field).toBeFocused();
          await expect(field).not.toHaveAttribute("data-interrupted");
          expect(await selectionOf(field)).toEqual([1, 5, "backward"]);
          await expect(field).toHaveValue("harbour");
        });
      }

      test("never shows an answer for filters since removed", async ({
        page,
      }) => {
        const field = await openSearch(page);
        await field.fill("unread harbour");
        await removeButton(page, "Unread").click();
        await expect(page.getByText(FIRST_TITLE)).toBeVisible();

        answers.resolve();
        await expect
          .poll(async () => (await commandsAsked(page)).unanswered)
          .toBe(0);

        await expect(page.getByText(FIRST_TITLE)).toBeVisible();
        await expect(page.getByText(SECOND_TITLE)).toHaveCount(0);
      });
    });

    test("leaves the keyboard down when a tap removes a filter while the field is not in use", async ({
      page,
      hasTouch,
    }) => {
      test.skip(!hasTouch, "touch screens only");
      const field = await openSearch(page);
      await field.fill("unread harbour");
      await expect(removeButton(page, "Unread")).toBeVisible();
      await field.blur();

      await removeButton(page, "Unread").tap();

      await expect(removeButton(page, "Unread")).toHaveCount(0);
      await expect(field).not.toBeFocused();
    });

    test("fades a new filter in without moving the words", async ({ page }) => {
      await holdMovement(page);
      const field = await openSearch(page);
      await field.fill("unread harbour");
      await expect(chip(page, "Unread")).toBeVisible();

      await field.fill("started harbour");

      await expect(chip(page, "Started")).toBeAttached();
      await expect
        .poll(() => motionOf(chip(page, "Started")))
        .toEqual({ moves: 0, fades: 1 });
      expect(await motionOf(chip(page, "Unread"))).toEqual(STILL);
      expect(await motionOf(field)).toEqual(STILL);
    });

    test("slides the filters that stay from where they were", async ({
      page,
    }) => {
      await holdMovement(page);
      const field = await openFilteredSearch(page);
      const chipBefore = await leftOf(chip(page, "Started"));
      const wordsBefore = await wordsStart(field);
      const spillBefore = await sidewaysSpill(page);

      await removeButton(page, "Unread").click();

      await expect
        .poll(() => motionOf(chip(page, "Started")))
        .toEqual({ moves: 1, fades: 0 });
      expect(await leftOf(chip(page, "Started"))).toBeCloseTo(chipBefore, 0);
      expect(await wordsStart(field)).toBeCloseTo(wordsBefore, 0);
      expect(await sidewaysSpill(page)).toEqual(spillBefore);
    });

    test("carries on from where things are drawn when a second filter goes mid-slide", async ({
      page,
    }) => {
      await holdMovement(page);
      await page.setViewportSize({ ...PHONE, width: 560 });
      const field = await openSearch(
        page,
        "/search?q=unread%20started%20finished%20harbour",
      );
      await expect(removeButton(page, "Finished")).toBeVisible();
      const chipBefore = await leftOf(chip(page, "Finished"));
      const wordsBefore = await wordsStart(field);

      await removeButton(page, "Unread").dispatchEvent("click");
      await expect(removeButton(page, "Unread")).toHaveCount(0);
      await removeButton(page, "Started").dispatchEvent("click");
      await expect(removeButton(page, "Started")).toHaveCount(0);

      await expect
        .poll(() => leftOf(chip(page, "Finished")))
        .toBeCloseTo(chipBefore, 0);
      expect(await wordsStart(field)).toBeCloseTo(wordsBefore, 0);
    });

    if (platform !== "ios") {
      test("settles at once when a removed filter takes a line with it, at twice the text size", async ({
        page,
      }) => {
        await holdMovement(page);
        await setTextScale(page, LARGEST_TEXT_SCALE);
        await page.setViewportSize({ ...PHONE, width: 360 });
        const field = await openSearch(page);
        await field.fill("unread started finished harbour");
        const row = page.getByRole("list", { name: "Filters", exact: true });
        await expect(removeButton(page, "Finished")).toBeVisible();
        const before = await row.evaluate((list) => list.clientHeight);
        await removeButton(page, "Unread").focus();

        await page.keyboard.press("Enter");

        await expect(removeButton(page, "Unread")).toHaveCount(0);
        expect(await row.evaluate((list) => list.clientHeight)).toBeLessThan(
          before,
        );
        expect((await motionOf(chip(page, "Started"))).moves).toBe(0);
        expect((await motionOf(field)).moves).toBe(0);
        await expect(field).toBeFocused();
        await expect(field).toHaveValue("harbour");
      });
    }

    if (platform !== "linux") {
      test("slides the words back when the last filter goes, and settles them once composing starts", async ({
        page,
      }) => {
        await holdMovement(page);
        const field = await openSearch(page, "/search?q=unread%20harbour");
        await field.focus();
        const wordsBefore = await wordsStart(field);

        await removeButton(page, "Unread").click();

        await expect
          .poll(() => motionOf(field))
          .toEqual({ moves: 1, fades: 0 });
        expect(await wordsStart(field)).toBeCloseTo(wordsBefore, 0);
        await compose(field, "harbour g");
        expect(await motionOf(field)).toEqual(STILL);
        expect(await wordsStart(field)).toBeLessThan(wordsBefore);
      });

      test("plays no movement when a filter goes while composing", async ({
        page,
      }) => {
        await holdMovement(page);
        const field = await openFilteredSearch(page);
        await compose(field, "harbour g");

        await removeButton(page, "Unread").click();

        await expect(removeButton(page, "Unread")).toHaveCount(0);
        expect(await motionOf(chip(page, "Started"))).toEqual(STILL);
        expect(await motionOf(field)).toEqual(STILL);
      });
    }

    test("leaves nothing behind when filters come and go in quick succession", async ({
      page,
    }) => {
      const field = await openSearch(page);
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));

      await field.evaluate(async (input: HTMLInputElement) => {
        const frame = () =>
          new Promise((resolve) => {
            requestAnimationFrame(resolve);
          });
        const type = (value: string) => {
          input.value = value;
          input.dispatchEvent(new InputEvent("input", { bubbles: true }));
        };
        for (const pauseBeforeRemoving of [true, false, true]) {
          type("unread started harbour");
          if (pauseBeforeRemoving) {
            await frame();
          } else {
            await Promise.resolve();
          }
          for (const remove of document.querySelectorAll<HTMLElement>(
            "button[aria-label^='Remove the']",
          )) {
            remove.click();
          }
          await frame();
        }
      });

      await expect(
        page.getByRole("button", { name: /^Remove the/u }),
      ).toHaveCount(0);
      await expect(page.locator("[data-condition-reflow]")).toHaveCount(1);
      await expect(field).toHaveValue("harbour");
      await expect.poll(() => motionOf(field)).toEqual(STILL);
      expect(errors).toEqual([]);
    });

    test("draws filters it opens with in place", async ({ page }) => {
      await holdMovement(page);

      const field = await openSearch(page, "/search?q=unread%20harbour");

      await expect(chip(page, "Unread")).toBeVisible();
      await expect(field).toHaveValue("harbour");
      expect(await motionOf(chip(page, "Unread"))).toEqual(STILL);
      expect(await motionOf(field)).toEqual(STILL);
    });

    for (const [setting, moves] of [
      ["normal", 1],
      ["reduced", 0],
      ["off", 0],
    ] as const) {
      test(`moves the filters that stay with motion ${setting}, right to left`, async ({
        page,
      }) => {
        await holdMovement(page);
        if (setting === "reduced") {
          await page.emulateMedia({ reducedMotion: "reduce" });
        }
        if (setting === "off") {
          await page.addInitScript((key) => {
            localStorage.setItem(key, "navigation");
          }, ANIMATIONS_PREFERENCE);
        }
        const field = await openSearch(page);
        await page.evaluate(() => {
          document.documentElement.dir = "rtl";
        });
        await field.fill("unread started harbour");
        await expect(removeButton(page, "Started")).toBeVisible();
        await removeButton(page, "Unread").focus();
        const chipBefore = await leftOf(chip(page, "Started"));

        await page.keyboard.press("Enter");

        await expect(removeButton(page, "Unread")).toHaveCount(0);
        await expect
          .poll(() => motionOf(chip(page, "Started")))
          .toEqual({ moves, fades: 0 });
        if (setting === "normal") {
          expect(await leftOf(chip(page, "Started"))).toBeCloseTo(
            chipBefore,
            0,
          );
        }
        await expect(field).toBeFocused();
        await expect(field).toHaveValue("harbour");
      });
    }
  });
}

test.describe("on a desktop", () => {
  test.use({
    platform: "linux",
    viewport: DESKTOP,
    backend: {
      ...DEFAULT_BACKEND,
      librarySearch: (_after, search: LibrarySearch) => ({
        series: foundByTitle(
          search.filter.unread === "only" ? [FIRST, SECOND] : [SECOND, FIRST],
        ),
        next: null,
      }),
    },
  });

  test("keeps the arrow-selected series when a removed filter reorders the results", async ({
    page,
  }) => {
    const field = await openSearch(page);
    await field.fill("unread harbour");
    const chosen = page.getByRole("option", { name: new RegExp(FIRST_TITLE) });
    await expect(chosen).toHaveAttribute("aria-posinset", "1");
    await field.press("ArrowDown");
    await expect(chosen).toHaveAttribute("aria-selected", "true");

    await removeButton(page, "Unread").click();

    await expect(chosen).toHaveAttribute("aria-posinset", "2");
    await expect(chosen).toHaveAttribute("aria-selected", "true");
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute(
      "aria-activedescendant",
      (await chosen.getAttribute("id")) ?? "",
    );
  });

  test("settles moving filters the moment Screenshot mode starts", async ({
    page,
  }) => {
    await holdMovement(page);
    const field = await openSearch(page);
    await field.fill("unread started harbour");
    await removeButton(page, "Unread").click();
    await expect
      .poll(async () => (await motionOf(chip(page, "Started"))).moves)
      .toBe(1);

    await page.keyboard.press("Control+Shift+H");

    await expect(page.getByText("Screenshot mode is on")).toBeAttached();
    expect(await motionOf(chip(page, "Started"))).toEqual(STILL);
    expect(await motionOf(field)).toEqual(STILL);
  });
});
