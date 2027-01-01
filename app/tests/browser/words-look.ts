import type { Page } from "@playwright/test";

import type { TextZoomPercent } from "../../src/lib/ipc/bindings.ts";
import type { FakeBackend, FakeChannel } from "./fake-backend.ts";
import { expect } from "./fixtures.ts";

interface WordsLook {
  readonly words: string;
  readonly look: string;
}

export async function growTextTo(page: Page, scale: number): Promise<void> {
  await page.evaluate((shown) => {
    document.documentElement.style.setProperty("--text-scale", String(shown));
  }, scale);
}

/** Every run of words in the page's own part, not the list beside it, a notice or a field whose label rests where it fits, with its type and the height and corner of the button around it; what a selector sets apart is left out, and so is the › between two folders, which ends a line on a tablet. */
export function wordsIn(
  page: Page,
  apart?: string,
): Promise<readonly WordsLook[]> {
  return page.locator("main").evaluate(
    (main, elsewhere) =>
      [...main.querySelectorAll<HTMLElement>("*")].flatMap((element) => {
        const words = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .join(" ")
          .replace(/^\s*›|›\s*$/gu, "")
          .trim();
        const isElsewhere = element.closest(elsewhere) !== null;
        if (words === "" || isElsewhere || !element.checkVisibility()) {
          return [];
        }
        const type = getComputedStyle(element);
        const button = element.closest("button");
        return [
          {
            words,
            look: [
              type.fontSize,
              type.fontWeight,
              type.letterSpacing,
              type.color,
              type.textDecorationLine,
              ...(button === null || button.role !== null
                ? []
                : [
                    getComputedStyle(button).minBlockSize,
                    getComputedStyle(button).borderRadius,
                  ]),
            ].join(" "),
          },
        ];
      }),
    [
      "nav, [data-slot=alert], [data-slot=outlined-field]",
      ...(apart === undefined ? [] : [apart]),
    ].join(", "),
  );
}

/** The words two windows both show whose looks differ, first window's look first. */
export function differing(
  before: readonly WordsLook[],
  after: readonly WordsLook[],
): readonly string[] {
  return before.flatMap(({ words, look }) => {
    const others = after.filter((other) => other.words === words);
    return others.length === 0 || others.some((other) => other.look === look)
      ? []
      : [`${words}: ${look}, not ${others[0]?.look ?? ""}`];
  });
}

let fontScales: FakeChannel<TextZoomPercent> | undefined;

/** A backend whose font size on the phone `growAndroidFontTo` can change. */
export function withFontScale(backend: FakeBackend): FakeBackend {
  return {
    ...backend,
    watchSystemFontScale: (channel) => {
      fontScales = channel;
      return null;
    },
  };
}

/** Android's web view grows only the type at the phone's font size, as `text-size-adjust` does in a mobile Chromium. */
export async function growAndroidFontTo(
  page: Page,
  percent: TextZoomPercent,
): Promise<void> {
  await expect.poll(() => fontScales).toBeDefined();
  await fontScales?.send(percent);
  await page.addStyleTag({
    content: `html { text-size-adjust: ${String(percent)}%; }`,
  });
  await expect(page.locator("html")).toHaveCSS(
    "--shown-text-scale",
    String(percent / 100),
  );
}

export function widthSpilled(page: Page): Promise<number> {
  return page
    .locator("main")
    .evaluate((main) => main.scrollWidth - main.clientWidth);
}
