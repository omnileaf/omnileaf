import {
  arbitraryVariantSelectors,
  type Compound,
  compoundOf,
  selectorList,
  stepsOf,
  styleSheetSelectors,
} from "./css-selectors.ts";

const PAGE_ELEMENTS = new Set(["main", "html", "body"]);
const SELECTOR_ARGUMENTS = new Set(["is", "where", "not", "has"]);
const ALTERNATIVES = new Set(["is", "where"]);
const DESCENDANT = " ";
const REASON =
  "restyles the whole page on every element added or removed under it; mark the page from the code that knows the state instead";

function alternativesOf(compound: Compound): Compound[] {
  return compound.pseudoClasses.flatMap(({ name, argument }) =>
    ALTERNATIVES.has(name) && argument !== undefined
      ? selectorList(argument)
          .map(stepsOf)
          .filter((steps) => steps.length === 1)
          .map(([only]) => compoundOf(only?.compound ?? ""))
      : [],
  );
}

function isPageElement(compound: Compound): boolean {
  return (
    PAGE_ELEMENTS.has(compound.type ?? "") ||
    compound.pseudoClasses.some(({ name }) => name === "root") ||
    alternativesOf(compound).some(isPageElement)
  );
}

function isPageWideHas(compound: Compound): boolean {
  const hasHas = compound.pseudoClasses.some(({ name }) => name === "has");
  return (
    (hasHas && isPageElement(compound)) ||
    alternativesOf(compound).some(isPageWideHas)
  );
}

function problemsInSelector(selector: string): string[] {
  return selectorList(selector).flatMap((complex) => {
    const steps = stepsOf(complex);
    const isPageWide = steps.some(
      ({ compound, combinator }) =>
        combinator === DESCENDANT && isPageWideHas(compoundOf(compound)),
    );
    const inArguments = steps.flatMap(({ compound }) =>
      compoundOf(compound).pseudoClasses.flatMap(({ name, argument }) =>
        SELECTOR_ARGUMENTS.has(name) && argument !== undefined
          ? problemsInSelector(argument)
          : [],
      ),
    );
    return [
      ...(isPageWide ? [complex.replaceAll(/\s+/g, " ")] : []),
      ...inArguments,
    ];
  });
}

export function pageWideHasProblems(source: string, path: string): string[] {
  const selectors = [
    ...(path.endsWith(".css") ? styleSheetSelectors(source) : []),
    ...arbitraryVariantSelectors(source),
  ];
  return selectors
    .flatMap(problemsInSelector)
    .map((selector) => `${selector} ${REASON}`);
}
