import { afterEach, expect, test } from "vitest";

import { captureRefusal } from "./capture-environment";

afterEach(() => {
  document.body.replaceChildren();
});

function page(html: string): void {
  const main = document.createElement("main");
  main.innerHTML = html;
  document.body.append(main);
}

test("lets a list of results that is part of the page be pictured", () => {
  page(`
    <input type="search" aria-controls="results" aria-expanded="false">
    <div id="results" role="listbox"><div role="option">Series 01</div></div>
    <div role="menu"><div role="menuitem">Sort</div></div>
  `);

  expect(captureRefusal(document)).toBeUndefined();
});

test("lets a search's results be pictured while its field lists them on the page", () => {
  page(`
    <input role="combobox" aria-controls="found" aria-expanded="true">
    <div id="found" role="listbox"><div role="option">Series 01</div></div>
  `);

  expect(captureRefusal(document)).toBeUndefined();
});

test("refuses a list or menu its control has popped out", () => {
  page(`
    <button aria-controls="choices" aria-expanded="true">Sort</button>
    <div id="choices" role="listbox"><div role="option">Title</div></div>
  `);

  expect(captureRefusal(document)).toBe("overlay");
});

test("refuses a menu floating over the page", () => {
  page(`
    <div data-bits-floating-content-wrapper>
      <div role="menu"><div role="menuitem">Edit details…</div></div>
    </div>
  `);

  expect(captureRefusal(document)).toBe("overlay");
});

test("refuses any open dialog, whatever it holds", () => {
  page(`<div role="dialog"><p>Sort and filter</p></div>`);

  expect(captureRefusal(document)).toBe("overlay");
});

test("refuses while part of the screen keeps changing on its own, as a folder being counted does", () => {
  page(`<span data-report-capture-changing>Counting… 38 found</span>`);

  expect(captureRefusal(document)).toBe("changing");
});

test("lets a screen be pictured once nothing on it keeps changing", () => {
  page(`<span data-report-capture-changing hidden>Counting…</span>`);

  expect(captureRefusal(document)).toBeUndefined();
});
