interface AllowedPlace {
  readonly path: RegExp;
  readonly reason: string;
}

/** The only places that may write a duration or a curve as a number, each with the reason it must. */
export const RAW_MOTION_ALLOWED: readonly AllowedPlace[] = [
  {
    path: /^src\/lib\/theme\/generated\//,
    reason: "written from the token source, which is where the numbers live",
  },
  {
    path: /\.test\.ts$/,
    reason: "tests assert the durations and curves a token resolves to",
  },
  {
    path: /^src\/lib\/navigation\/android-system-motion\.ts$/,
    reason:
      "Android's own back-gesture numbers, copied from the system so the preview matches it",
  },
  {
    path: /^src\/lib\/navigation\/css-easing\.ts$/,
    reason: "writes a computed curve as CSS linear(), holding no curve itself",
  },
];

const MOTION_PROPERTY =
  /^(?:transition|transition-duration|transition-delay|transition-timing-function|animation|animation-duration|animation-delay|animation-timing-function|--animate-[\w-]+|--delay-[\w-]+|--ease-[\w-]+|--transition-duration-[\w-]+)$/;
const DECLARATION = /(?<![\w-])(-{0,2}[a-z][\w-]*)\s*:\s*([^;{}]*)/g;
const TIME = /(?<![\w.-])(\d*\.?\d+)(ms|s)(?![\w-])/g;
const CURVE_FUNCTION = /(?<![\w-])(cubic-bezier|linear|steps)\(/g;
const NAMED_EASING =
  /(?<![\w-])(ease-in-out|ease-in|ease-out|ease|linear|step-start|step-end)(?![\w-])/g;
const VARIABLE = /var\([^()]*\)/g;
const STRING_OR_COMMENT =
  /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const SVELTE_STRING_OR_COMMENT = new RegExp(
  String.raw`(?<=\sclass\s*=\s*)(?:"(?:[^"{\\]|\{[^{}]*\}|\\.)*"|'(?:[^'{\\]|\{[^{}]*\}|\\.)*')|${STRING_OR_COMMENT.source}`,
  "g",
);
const TIME_IN_STRING = /\dm?s(?![\w-])|\}m?s(?![\w-])/;
const STYLE_BLOCK = /(<style[^>]*>)([\s\S]*?)<\/style>/g;
const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;
const TAILWIND_MOTION_CLASS =
  /(?<=^|[\s"'`:!])(?:duration|delay|ease|animate)-(?:\[[^\]\s]*\]|\d[\w.]*|linear|in|initial)(?![\w-])/g;
const NUMERIC_TIMING =
  /(?<![\w.])(duration|delay|durationMs)\s*:\s*(\d*\.?\d+)(?![\w.])/g;
const ANIMATE_CALL = /\.animate\(/g;
const ANIMATE_DURATION = /^\s*(\d*\.?\d+)\s*,?\s*\)/;
const WHOLE_NAMED_EASING =
  /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/;

interface Found {
  readonly at: number;
  readonly what: string;
}

function blanked(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function withoutVariables(value: string): string {
  let rest = value;
  let previous = "";
  while (previous !== rest) {
    previous = rest;
    rest = rest.replace(VARIABLE, (found) => blanked(found));
  }
  return rest;
}

function isZero(amount: string): boolean {
  return Number.parseFloat(amount) === 0;
}

function valueProblems(value: string, at: number): Found[] {
  const bare = withoutVariables(value);
  const times = [...bare.matchAll(TIME)]
    .filter(([, amount = ""]) => !isZero(amount))
    .map((match) => ({
      at: at + match.index,
      what: `a raw duration, ${match[0]}`,
    }));
  const curves = curveProblems(value, at);
  const named = [...bare.matchAll(NAMED_EASING)].map((match) => ({
    at: at + match.index,
    what: `a named easing, ${match[0]}`,
  }));
  return [...times, ...curves, ...named];
}

function declarationProblems(css: string, offset = 0): Found[] {
  return [...css.matchAll(DECLARATION)].flatMap((match) => {
    const [whole, property = "", value = ""] = match;
    if (!MOTION_PROPERTY.test(property)) {
      return [];
    }
    return valueProblems(value, offset + match.index + whole.indexOf(value));
  });
}

function cssProblems(css: string): Found[] {
  return declarationProblems(css.replace(CSS_COMMENT, blanked));
}

function curveProblems(text: string, at: number): Found[] {
  return [...withoutVariables(text).matchAll(CURVE_FUNCTION)].map((match) => ({
    at: at + match.index,
    what: `a raw curve, ${match[1] ?? ""}()`,
  }));
}

function withoutRepeats(found: readonly Found[]): Found[] {
  const seen = new Set<string>();
  return found.filter(({ at, what }) => {
    const key = `${String(at)} ${what}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function stringProblems(literal: string, at: number): Found[] {
  const inside = literal.slice(1, -1);
  const start = at + 1;
  const classes = [...inside.matchAll(TAILWIND_MOTION_CLASS)].map((match) => ({
    at: start + match.index,
    end: start + match.index + match[0].length,
    what: `a Tailwind duration or easing outside the tokens, ${match[0]}`,
  }));
  const isInClass = (found: Found) =>
    classes.some((name) => found.at > name.at && found.at < name.end);
  const values = TIME_IN_STRING.test(inside)
    ? valueProblems(inside, start)
    : WHOLE_NAMED_EASING.test(inside.trim())
      ? [{ at: start, what: `a named easing, ${inside.trim()}` }]
      : [];
  const others = [
    ...curveProblems(inside, start),
    ...values,
    ...declarationProblems(inside, start),
  ].filter((found) => !isInClass(found));
  return withoutRepeats([
    ...classes.map(({ at: classAt, what }) => ({ at: classAt, what })),
    ...others,
  ]);
}

function isComment(text: string): boolean {
  return text.startsWith("//") || text.startsWith("/*");
}

function animateDuration(code: string, start: number): string | undefined {
  const delimiters = /[()[\]{},]/g;
  delimiters.lastIndex = start;
  let depth = 0;
  for (
    let match = delimiters.exec(code);
    match;
    match = delimiters.exec(code)
  ) {
    const [delimiter] = match;
    if (delimiter === ",") {
      if (depth === 0) {
        return ANIMATE_DURATION.exec(code.slice(delimiters.lastIndex))?.[1];
      }
    } else if (delimiter === "(" || delimiter === "[" || delimiter === "{") {
      depth += 1;
    } else if (depth === 0) {
      return undefined;
    } else {
      depth -= 1;
    }
  }
  return undefined;
}

function scriptProblems(
  source: string,
  stringOrComment = STRING_OR_COMMENT,
): Found[] {
  const literals = [...source.matchAll(stringOrComment)].filter(
    ([text]) => !isComment(text),
  );
  const inStrings = literals.flatMap((match) =>
    stringProblems(match[0], match.index),
  );
  const code = source.replace(stringOrComment, blanked);
  const timings = [...code.matchAll(NUMERIC_TIMING)]
    .filter(([, , amount = ""]) => !isZero(amount))
    .map((match) => ({
      at: match.index,
      what: `a numeric ${match[1] ?? ""}, ${match[2] ?? ""}`,
    }));
  const animations = [...code.matchAll(ANIMATE_CALL)].flatMap((match) => {
    const amount = animateDuration(code, match.index + match[0].length);
    return amount === undefined || isZero(amount)
      ? []
      : [
          {
            at: match.index,
            what: `a numeric duration passed to animate, ${amount}`,
          },
        ];
  });
  return [...inStrings, ...timings, ...animations];
}

function svelteProblems(source: string): Found[] {
  const styles = [...source.matchAll(STYLE_BLOCK)];
  const inStyles = styles.flatMap((match) => {
    const [, opening = "", css = ""] = match;
    return cssProblems(css).map((found) => ({
      ...found,
      at: found.at + match.index + opening.length,
    }));
  });
  const script = source.replace(STYLE_BLOCK, blanked);
  return [...inStyles, ...scriptProblems(script, SVELTE_STRING_OR_COMMENT)];
}

function lineOf(source: string, at: number): number {
  return source.slice(0, at).split("\n").length;
}

export function isAllowed(path: string): boolean {
  const normalizedPath = path.replaceAll("\\", "/");
  return RAW_MOTION_ALLOWED.some((place) => place.path.test(normalizedPath));
}

/** Names each duration or curve written as a raw number or keyword instead of a motion token, so motion stays in one place per platform. */
export function rawMotionProblems(source: string, path: string): string[] {
  if (isAllowed(path)) {
    return [];
  }
  const found = path.endsWith(".css")
    ? cssProblems(source)
    : path.endsWith(".svelte")
      ? svelteProblems(source)
      : scriptProblems(source);
  return found
    .toSorted((first, second) => first.at - second.at)
    .map(
      ({ at, what }) =>
        `line ${String(lineOf(source, at))}: ${what}; use a motion token`,
    );
}
