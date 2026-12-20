import { afterEach, expect, test } from "vitest";

import { BLANKED, blankTypedText } from "./typed-text";

afterEach(() => {
  document.body.replaceChildren();
});

function page(html: string): HTMLElement {
  const main = document.createElement("main");
  main.innerHTML = html;
  document.body.append(main);
  return main;
}

function blanked(main: HTMLElement): string[] {
  return [...main.querySelectorAll(`[${BLANKED}]`)].map((element) =>
    element.textContent.trim(),
  );
}

test("blanks every drawn line that repeats what the person typed", () => {
  const main = page(`
    <input type="search" value="  Lighthouse Keeper ">
    <h2>Nothing matches “Lighthouse keeper”</h2>
    <p>Series 03</p>
    <p>Search the library for <b>“LIGHTHOUSE KEEPER”</b></p>
  `);

  blankTypedText(document);

  expect(blanked(main)).toEqual([
    "Nothing matches “Lighthouse keeper”",
    "“LIGHTHOUSE KEEPER”",
  ]);
});

test("reads text areas and editable text too", () => {
  const main = page(`
    <textarea>Author Q</textarea>
    <div contenteditable="true">Private Folder</div>
    <p>By Author Q</p>
    <p>In Private Folder</p>
  `);

  blankTypedText(document);

  expect(blanked(main)).toEqual(["By Author Q", "In Private Folder"]);
});

test("leaves the screen alone when nothing is typed", () => {
  const main = page(`<input value="   "><p>Series 03</p>`);

  blankTypedText(document);

  expect(blanked(main)).toEqual([]);
});

test("shows the lines again once the picture is taken", () => {
  const main = page(`<input value="Sample Series 01"><p>Sample Series 01</p>`);

  blankTypedText(document).show();

  expect(blanked(main)).toEqual([]);
});

test("leaves sliders, boxes and number fields out of what was typed", () => {
  const main = page(`
    <input type="range" value="5" min="1" max="20">
    <input type="checkbox" value="on" checked>
    <input type="radio" value="paged" checked>
    <input type="number" value="12">
    <p>Page 5 of 20</p>
    <p>on</p>
    <p>paged</p>
    <p>12 volumes</p>
  `);

  blankTypedText(document);

  expect(blanked(main)).toEqual([]);
});

test("counts only the lines a later pass finds newly", () => {
  const main = page(`<input value="Sample Series 01"><p>Sample Series 01</p>`);
  const first = blankTypedText(document);
  const late = document.createElement("p");
  late.textContent = "Nothing matches “Sample Series 01”";
  main.append(late);

  const second = blankTypedText(document);

  expect([first.count, second.count]).toEqual([1, 1]);
  expect(blankTypedText(document).count).toBe(0);
});
