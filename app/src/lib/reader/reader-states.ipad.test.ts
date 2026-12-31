import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import { followCorePlatform } from "#lib/page/platform.ts";

import AutoScrollBarHarness from "./AutoScrollBarHarness.svelte";
import BookProblem from "./BookProblem.svelte";
import PageLoading from "./PageLoading.svelte";
import PageProblem from "./PageProblem.svelte";
import ReaderGuideHarness from "./ReaderGuideHarness.svelte";
import StripFoundCardHarness from "./StripFoundCardHarness.svelte";
import { leavesNowhere, seriesWayBackOf } from "./way-back-for-tests";

const HELD = [
  { held: "upright", size: { width: 834, height: 1194 } },
  { held: "on its side", size: { width: 1180, height: 820 } },
] as const;
const TARGET_PX = 44;
const ROUND = 20;
const CLOSE_PX = 1;
const WIDEST_CARD_PX = 416;

afterEach(() => {
  delete document.documentElement.dataset.platform;
  delete document.documentElement.dataset.theme;
  document.body.replaceChildren();
});

async function onAnIpad(size: (typeof HELD)[number]["size"]): Promise<void> {
  followCorePlatform("ios");
  document.documentElement.dataset.theme = "dark";
  await page.viewport(size.width, size.height);
}

function middleOf(element: Element): number {
  const { left, width } = element.getBoundingClientRect();
  return left + width / 2;
}

function kitIcons(): number {
  return document.querySelectorAll("[data-icon]").length;
}

for (const { held, size } of HELD) {
  describe(`an iPad ${held}`, () => {
    test("scrolls by itself under a round bar that ends in the play button", async () => {
      await onAnIpad(size);
      await render(AutoScrollBarHarness, {
        platform: "ios",
        speed: { kind: "set", screensPerMinute: 3 },
        onSpeed: () => undefined,
      });
      const bar = page.getByRole("region", { name: "Auto scroll" }).element();
      const buttons = page.getByRole("button").elements();

      expect(
        Number.parseFloat(getComputedStyle(bar).borderTopLeftRadius),
      ).toBeGreaterThan(ROUND);
      expect(buttons.at(-1)?.getAttribute("aria-label")).toMatch(
        /pause|play/iu,
      );
      expect(kitIcons()).toBe(buttons.length);
      for (const button of buttons) {
        const { width, height } = button.getBoundingClientRect();
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(TARGET_PX);
      }
      expect(Math.abs(middleOf(bar) - size.width / 2)).toBeLessThanOrEqual(
        CLOSE_PX,
      );
    });

    test("names its tap zones in capsules over a card in the middle", async () => {
      await onAnIpad(size);
      await render(ReaderGuideHarness, { platform: "ios", zones: "edges" });
      const card = page.getByRole("note").element();
      const names = [...document.querySelectorAll("[data-zone-name]")];

      expect(names.map((name) => name.textContent.trim())).toEqual([
        "Previous page",
        "Show the controls",
        "Next page",
      ]);
      expect(card.querySelector("svg, [data-icon]")).toBeNull();
      expect(card.getBoundingClientRect().width).toBeLessThanOrEqual(
        WIDEST_CARD_PX + CLOSE_PX,
      );
      expect(Math.abs(middleOf(card) - size.width / 2)).toBeLessThanOrEqual(
        CLOSE_PX,
      );
      const done = page.getByRole("button", { name: "Got it" }).element();
      expect(getComputedStyle(done).borderTopLeftRadius).not.toBe("0px");
      expect(done.getBoundingClientRect().top).toBeGreaterThan(
        page
          .getByText(/^Tap the/u)
          .first()
          .element()
          .getBoundingClientRect().bottom,
      );
    });

    test("offers a page that failed again in the kit's buttons", async () => {
      await onAnIpad(size);
      await render(PageProblem, {
        failedPage: 13,
        retryingPage: undefined,
        slowPage: undefined,
        isLate: false,
        surface: "black",
        bookTitle: "Volume 3",
        onTryAgain: () => undefined,
        onNextPage: () => undefined,
        onFocusLeft: () => undefined,
      });
      const again = page.getByRole("button", { name: "Try again" }).element();
      const next = page.getByRole("button", { name: "Next page" }).element();

      expect(kitIcons()).toBe(3);
      for (const button of [again, next]) {
        const { height } = button.getBoundingClientRect();
        expect(height).toBeGreaterThanOrEqual(TARGET_PX);
        expect(
          Number.parseFloat(getComputedStyle(button).borderTopLeftRadius),
        ).toBeGreaterThanOrEqual(height / 2);
      }
    });

    test("asks about a found strip on a narrow card with round buttons", async () => {
      await onAnIpad(size);
      await render(StripFoundCardHarness, { platform: "ios" });
      const card = page.getByRole("note").element();

      expect(card.querySelector("svg, [data-icon]")).toBeNull();
      expect(card.getBoundingClientRect().width).toBeLessThanOrEqual(
        WIDEST_CARD_PX + CLOSE_PX,
      );
      expect(Math.abs(middleOf(card) - size.width / 2)).toBeLessThanOrEqual(
        CLOSE_PX,
      );
      for (const button of page.getByRole("button").elements()) {
        const { height } = button.getBoundingClientRect();
        expect(height).toBeGreaterThanOrEqual(TARGET_PX);
        expect(
          Number.parseFloat(getComputedStyle(button).borderTopLeftRadius),
        ).toBeGreaterThanOrEqual(height / 2);
      }
    });

    test("leaves a book that won't open by a round button", async () => {
      await onAnIpad(size);
      await render(BookProblem, {
        kind: "unreadable",
        place: null,
        platform: "ios",
        onShowFile: () => undefined,
        wayBack: seriesWayBackOf(null),
        onBack: leavesNowhere,
      });
      const show = page.getByRole("button", { name: "Show in Files" });
      const { height } = show.element().getBoundingClientRect();

      expect(height).toBeGreaterThanOrEqual(TARGET_PX);
      expect(
        Number.parseFloat(getComputedStyle(show.element()).borderTopLeftRadius),
      ).toBeGreaterThanOrEqual(height / 2);
    });

    test("waits for a page under the system's spinner", async () => {
      await onAnIpad(size);
      const screen = await render(PageLoading, {
        label: "Loading page 1",
        surface: "black",
      });

      expect(
        screen.container.querySelector("[data-slot=activity-indicator]"),
      ).not.toBeNull();
    });
  });
}
