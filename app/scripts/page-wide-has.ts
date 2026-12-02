const PAGE_ELEMENT = /(?<![\w-])(?:main|html|body|:root)(?![\w-])/g;
const HAS = ":has(";
const IDENTIFIER = /^-?[\w-]+/;
const ENDS_A_COMPOUND = /[\s{},)>+~]/;
const NOT_A_DESCENDANT = /[{},)>+~]/;
const REASON =
  "restyles the whole page on every element added or removed under it; mark the page from the code that knows the state instead";

function closingOf(source: string, open: number): number {
  const closer = source[open] === "[" ? "]" : ")";
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (character === source[open]) {
      depth += 1;
    } else if (character === closer) {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }
  return source.length;
}

interface Compound {
  readonly end: number;
  readonly hasHas: boolean;
}

function compoundFrom(source: string, start: number): Compound {
  let index = start;
  let hasHas = false;
  while (index < source.length) {
    const rest = source.slice(index);
    if (rest.startsWith(HAS)) {
      hasHas = true;
      index = closingOf(source, index + HAS.length - 1);
    } else if (rest.startsWith("[")) {
      index = closingOf(source, index);
    } else if (/^[.#:]-?[\w-]/.test(rest)) {
      const name = IDENTIFIER.exec(rest.slice(1))?.[0] ?? "";
      index += 1 + name.length;
      if (source[index] === "(") {
        index = closingOf(source, index);
      }
    } else {
      break;
    }
  }
  return { end: index, hasHas };
}

function descendantAfter(source: string, end: number): string | undefined {
  const gap = /^\s+/.exec(source.slice(end))?.[0] ?? "";
  const next = source[end + gap.length];
  if (gap === "" || next === undefined || NOT_A_DESCENDANT.test(next)) {
    return undefined;
  }
  let stop = end + gap.length;
  while (stop < source.length && !ENDS_A_COMPOUND.test(source[stop] ?? "")) {
    stop += 1;
  }
  return source.slice(end + gap.length, stop);
}

export function pageWideHasProblems(source: string): string[] {
  return [...source.matchAll(PAGE_ELEMENT)].flatMap((found) => {
    const start = found.index;
    const { end, hasHas } = compoundFrom(source, start + found[0].length);
    const descendant = hasHas ? descendantAfter(source, end) : undefined;
    return descendant === undefined
      ? []
      : [`${source.slice(start, end)} ${descendant} ${REASON}`];
  });
}
