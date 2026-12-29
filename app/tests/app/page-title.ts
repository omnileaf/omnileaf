import { type Locator, xpath } from "./webdriver.ts";

/** Holds unless a page at its top draws its title in the bar alone, which only a scrolled page may do. */
export const TITLE_WHOLE_AT_TOP = `return [...document.querySelectorAll("main h1")].every((title) => getComputedStyle(title).opacity === "1" || title.closest("main").scrollTop > 0);`;

/** A page's title where a person sees it: the page's own, or the top bar's copy once an Android phone has folded that one away, which a driver then counts as hidden. */
export function pageTitle(title: string): Locator {
  const named = `[normalize-space()='${title}']`;
  return xpath(
    `//main//h1${named} | //main//*[self::header or @data-title-bar]/span[@aria-hidden='true']/descendant-or-self::span${named}`,
  );
}
