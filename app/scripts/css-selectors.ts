const CLOSERS: Readonly<Record<string, string>> = { "(": ")", "[": "]" };
const QUOTES = new Set(['"', "'"]);
const IDENTIFIER = /^(?:\\.|[\w-])+/;
const TYPE = /^[a-z][\w-]*/i;
const COMBINATOR = /[\s>+~]/;
const AT_RULE_NAME = /^@([\w-]+)/;
const CUSTOM_VARIANT_SELECTOR = /^@custom-variant\s+[\w-]+\s*\(/;
const AT_RULES_WITHOUT_STYLE_RULES = new Set([
  "keyframes",
  "font-face",
  "property",
  "page",
  "theme",
]);
const ARBITRARY_VARIANT_START = /(?:^|[\s"'`:{])$/;
const IN_VARIANT = "in-";
const ESCAPE = "\\";
const SPACE_IN_A_CLASS = /(?<!\\)_/g;
const COMMENT = /\/\*[\s\S]*?\*\//g;

function endOfString(text: string, open: number): number {
  let index = open + 1;
  while (index < text.length) {
    const character = text[index];
    if (character === ESCAPE) {
      index += 2;
    } else if (character === text[open]) {
      return index + 1;
    } else {
      index += 1;
    }
  }
  return text.length;
}

function afterEscapeOrString(text: string, index: number): number | undefined {
  const character = text[index] ?? "";
  if (character === ESCAPE) {
    return index + 2;
  }
  return QUOTES.has(character) ? endOfString(text, index) : undefined;
}

export function closingOf(text: string, open: number): number {
  const expected: string[] = [];
  let index = open;
  while (index < text.length) {
    const skipped = afterEscapeOrString(text, index);
    if (skipped !== undefined) {
      index = skipped;
      continue;
    }
    const character = text[index] ?? "";
    if (character in CLOSERS) {
      expected.push(CLOSERS[character] ?? "");
    } else if (character === expected.at(-1)) {
      expected.pop();
      if (expected.length === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return text.length;
}

function topLevelPieces(text: string, separator: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  let index = 0;
  while (index < text.length) {
    const skipped = afterEscapeOrString(text, index);
    if (skipped !== undefined) {
      index = skipped;
      continue;
    }
    const character = text[index] ?? "";
    if (character in CLOSERS) {
      index = closingOf(text, index);
      continue;
    }
    if (character === separator) {
      pieces.push(text.slice(start, index));
      start = index + 1;
    }
    index += 1;
  }
  pieces.push(text.slice(start));
  return pieces;
}

export function selectorList(selector: string): string[] {
  return topLevelPieces(selector, ",")
    .map((complex) => complex.trim())
    .filter((complex) => complex !== "");
}

export interface Step {
  readonly compound: string;
  readonly combinator: string | undefined;
}

export function stepsOf(complex: string): Step[] {
  const steps: Step[] = [];
  let compoundStart = 0;
  let index = 0;
  const endCompound = (end: number): void => {
    const compound = complex.slice(compoundStart, end);
    let next = end;
    while (next < complex.length && COMBINATOR.test(complex[next] ?? "")) {
      next += 1;
    }
    const combinator = complex.slice(end, next).trim() || " ";
    if (compound !== "") {
      steps.push({
        compound,
        combinator: next < complex.length ? combinator : undefined,
      });
    }
    compoundStart = next;
    index = next;
  };
  while (index < complex.length) {
    const character = complex[index] ?? "";
    const skipped = afterEscapeOrString(complex, index);
    if (skipped !== undefined) {
      index = skipped;
    } else if (character in CLOSERS) {
      index = closingOf(complex, index);
    } else if (COMBINATOR.test(character)) {
      endCompound(index);
    } else {
      index += 1;
    }
  }
  endCompound(complex.length);
  return steps;
}

export interface PseudoClass {
  readonly name: string;
  readonly argument: string | undefined;
}

export interface Compound {
  readonly type: string | undefined;
  readonly pseudoClasses: readonly PseudoClass[];
}

export function compoundOf(text: string): Compound {
  const type = TYPE.exec(text)?.[0];
  const pseudoClasses: PseudoClass[] = [];
  let index = type?.length ?? 0;
  while (index < text.length) {
    const character = text[index] ?? "";
    if (character === "[") {
      index = closingOf(text, index);
    } else if (character === "." || character === "#") {
      index += 1 + (IDENTIFIER.exec(text.slice(index + 1))?.[0].length ?? 0);
    } else if (character === ":") {
      const colons = text.startsWith("::", index) ? 2 : 1;
      const name = IDENTIFIER.exec(text.slice(index + colons))?.[0] ?? "";
      index += colons + name.length;
      let argument: string | undefined;
      if (text[index] === "(") {
        const close = closingOf(text, index);
        argument = text.slice(index + 1, close - 1);
        index = close;
      }
      pseudoClasses.push({ name: name.toLowerCase(), argument });
    } else {
      index += 1;
    }
  }
  return { type: type?.toLowerCase(), pseudoClasses };
}

function nestedIn(selector: string, parent: string): string {
  return selectorList(selector)
    .map((complex) =>
      complex.includes("&")
        ? complex.replaceAll("&", `:is(${parent})`)
        : `:is(${parent}) ${complex}`,
    )
    .join(", ");
}

interface Block {
  readonly selector: string | undefined;
  readonly holdsStyleRules: boolean;
}

export function styleSheetSelectors(styles: string): string[] {
  const source = styles.replaceAll(COMMENT, "");
  const selectors: string[] = [];
  const open: Block[] = [{ selector: undefined, holdsStyleRules: true }];
  let preludeStart = 0;
  let index = 0;
  while (index < source.length) {
    const skipped = afterEscapeOrString(source, index);
    if (skipped !== undefined) {
      index = skipped;
      continue;
    }
    const character = source[index] ?? "";
    if (character === "(") {
      index = closingOf(source, index);
      continue;
    }
    const prelude = source.slice(preludeStart, index).trim();
    const enclosing = open.at(-1) ?? {
      selector: undefined,
      holdsStyleRules: false,
    };
    if (character === "{") {
      const atRule = AT_RULE_NAME.exec(prelude)?.[1];
      if (atRule !== undefined) {
        open.push({
          selector: enclosing.selector,
          holdsStyleRules:
            enclosing.holdsStyleRules &&
            !AT_RULES_WITHOUT_STYLE_RULES.has(atRule),
        });
      } else if (enclosing.holdsStyleRules) {
        const selector =
          enclosing.selector === undefined
            ? prelude
            : nestedIn(prelude, enclosing.selector);
        selectors.push(selector);
        open.push({ selector, holdsStyleRules: true });
      } else {
        open.push(enclosing);
      }
      preludeStart = index + 1;
    } else if (character === ";") {
      const variant = CUSTOM_VARIANT_SELECTOR.exec(prelude);
      if (variant !== null) {
        const parenthesis =
          preludeStart + source.slice(preludeStart).indexOf("(");
        selectors.push(
          source.slice(parenthesis + 1, closingOf(source, parenthesis) - 1),
        );
      }
      preludeStart = index + 1;
    } else if (character === "}") {
      open.pop();
      preludeStart = index + 1;
    }
    index += 1;
  }
  return selectors;
}

function isInVariant(text: string, open: number): boolean {
  const variantStart = open - IN_VARIANT.length;
  return (
    text.slice(variantStart, open) === IN_VARIANT &&
    ARBITRARY_VARIANT_START.test(
      text.slice(Math.max(0, variantStart - 1), variantStart),
    )
  );
}

export function arbitraryVariantSelectors(text: string): string[] {
  const selectors: string[] = [];
  for (
    let index = text.indexOf("[");
    index !== -1;
    index = text.indexOf("[", index + 1)
  ) {
    const isIn = isInVariant(text, index);
    if (
      !isIn &&
      !ARBITRARY_VARIANT_START.test(text.slice(Math.max(0, index - 1), index))
    ) {
      continue;
    }
    const close = closingOf(text, index);
    const variant = text
      .slice(index + 1, close - 1)
      .replaceAll(SPACE_IN_A_CLASS, " ");
    if (text[close] !== ":") {
      continue;
    }
    if (isIn) {
      selectors.push(`:where(${variant}) &`);
      index = close - 1;
    } else if (variant.includes("&")) {
      selectors.push(variant);
      index = close - 1;
    }
  }
  return selectors;
}
