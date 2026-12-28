import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { KEEP_TAPS_SCRIPT, LAST_TAPS_SCRIPT } from "./last-taps.ts";

const LOADED_AT = Date.parse("2026-12-28T04:00:00.000Z");

interface Tapped {
  readonly name: string;
  readonly isConnected: boolean;
}

interface Page {
  readonly run: (script: string) => unknown;
  readonly press: (type: string, tapped?: Tapped, x?: number) => Event;
}

function linkNamed({ name, isConnected }: Tapped): object {
  const link = {
    localName: "a",
    textContent: name,
    isConnected,
    getAttribute: () => null,
    closest: () => link,
  };
  return link;
}

/** A page with just enough of a browser for the two scripts, since these tests run in Node. */
function openPage(): Page {
  const window = new EventTarget();
  const context = {
    window,
    location: { pathname: "/series/1" },
    performance: { timeOrigin: LOADED_AT },
  };
  return {
    run: (script) => {
      const answer: unknown = runInNewContext(
        `(() => { ${script} })()`,
        context,
      );
      return answer;
    },
    press: (
      type,
      tapped = { name: "Volume 1", isConnected: true },
      clientX = 120,
    ) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperties(event, {
        target: { value: linkNamed(tapped) },
        timeStamp: { value: 1500 },
        clientX: { value: clientX },
        clientY: { value: 300.4 },
      });
      window.dispatchEvent(event);
      return event;
    },
  };
}

test("tells when, where and on what each tap landed, and whether the page handled it", () => {
  const page = openPage();
  page.run(KEEP_TAPS_SCRIPT);

  page.press("pointerdown");
  page.press("click").preventDefault();

  expect(page.run(LAST_TAPS_SCRIPT)).toBe(
    [
      '2026-12-28T04:00:01.500Z  pointerdown  120,300  a "Volume 1"  on /series/1  not handled',
      '2026-12-28T04:00:01.500Z  click  120,300  a "Volume 1"  on /series/1  handled',
    ].join("\n"),
  );
});

test("marks a tap on something the page had already replaced", () => {
  const page = openPage();
  page.run(KEEP_TAPS_SCRIPT);

  page.press("click", { name: "Volume 1", isConnected: false });

  expect(page.run(LAST_TAPS_SCRIPT)).toContain('a "Volume 1" (already gone)');
});

test("keeps each tap once and only the last forty", () => {
  const page = openPage();
  page.run(KEEP_TAPS_SCRIPT);
  page.run(KEEP_TAPS_SCRIPT);

  for (let x = 1; x <= 41; x += 1) {
    page.press("click", undefined, x);
  }

  const lines = String(page.run(LAST_TAPS_SCRIPT)).split("\n");
  expect(lines).toHaveLength(40);
  expect(lines[0]).toContain("  2,300  ");
});

test("tells a page nobody tapped from one that was loaded too late to know", () => {
  const page = openPage();

  expect(page.run(LAST_TAPS_SCRIPT)).toBe(
    "No taps kept: this page was loaded during the test.",
  );
  page.run(KEEP_TAPS_SCRIPT);
  expect(page.run(LAST_TAPS_SCRIPT)).toBe("No taps reached the page.");
});
