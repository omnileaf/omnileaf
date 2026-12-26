import { afterEach, expect, test } from "vitest";

import { LinkTaps } from "./link-taps";

const cleanUps: (() => void)[] = [];

afterEach(() => {
  for (const cleanUp of cleanUps.splice(0)) {
    cleanUp();
  }
});

function heard(markup: string, init: MouseEventInit = {}) {
  const taps = new LinkTaps();
  const hosts: string[] = [];
  taps.takenBy(({ url }) => {
    hosts.push(`${url.pathname}${url.search}`);
  });
  const holder = document.createElement("div");
  holder.innerHTML = markup;
  document.body.append(holder);
  document.documentElement.addEventListener("click", taps.hear);
  const isLeftToTheBrowser = { value: false };
  const stopLeaving = (event: Event): void => {
    isLeftToTheBrowser.value = !event.defaultPrevented;
    event.preventDefault();
  };
  addEventListener("click", stopLeaving);
  cleanUps.push(() => {
    holder.remove();
    document.documentElement.removeEventListener("click", taps.hear);
    removeEventListener("click", stopLeaving);
  });
  const tap = (selector = "a"): void => {
    holder
      .querySelector(selector)
      ?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, ...init }),
      );
  };
  return { taps, hosts, tap, isLeftToTheBrowser };
}

test("takes a plain tap on a link, and on what lies inside it", () => {
  const { hosts, tap, isLeftToTheBrowser } = heard(
    `<a href="/history?from=about"><span>History</span></a>`,
  );

  tap("span");

  expect(hosts).toEqual(["/history?from=about"]);
  expect(isLeftToTheBrowser.value).toBe(false);
});

test.each([
  ["one made with Ctrl held", `<a href="/x">x</a>`, { ctrlKey: true }],
  ["one made with ⌘ held", `<a href="/x">x</a>`, { metaKey: true }],
  ["one made with Shift held", `<a href="/x">x</a>`, { shiftKey: true }],
  ["one made with Alt held", `<a href="/x">x</a>`, { altKey: true }],
  ["one of the middle button", `<a href="/x">x</a>`, { button: 1 }],
  ["one on a link to another tab", `<a href="/x" target="_blank">x</a>`, {}],
  ["one on a download", `<a href="/x" download>x</a>`, {}],
  ["one on another site", `<a href="https://example.com/x">x</a>`, {}],
  ["one on a place in this page", `<a href="#place">x</a>`, {}],
  ["one beside every link", `<a>x</a>`, {}],
])("leaves %s to the browser", (_, markup, init) => {
  const { hosts, tap, isLeftToTheBrowser } = heard(markup, init);

  tap();

  expect(hosts).toEqual([]);
  expect(isLeftToTheBrowser.value).toBe(true);
});

test("leaves a tap that the page has dealt with alone", () => {
  const { hosts, tap } = heard(`<a href="/x"><b>x</b></a>`);
  document.querySelector("b")?.addEventListener("click", (event) => {
    event.preventDefault();
  });

  tap("b");

  expect(hosts).toEqual([]);
});

test("leaves every tap to the router once nobody takes them", () => {
  const { taps, hosts, tap, isLeftToTheBrowser } = heard(`<a href="/x">x</a>`);

  taps.takenBy(() => undefined)();
  tap();

  expect(hosts).toEqual([]);
  expect(isLeftToTheBrowser.value).toBe(true);
});
