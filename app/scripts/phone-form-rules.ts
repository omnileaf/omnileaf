import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

import { ON_THE_CLIENT_BUILD } from "./client-build.ts";
import { closingOf, selectorList } from "./css-selectors.ts";

type FormPlatform = "android" | "ios";

/** The pages each platform keeps in the phone's form in a wider window, the layouts around them, and the parts that take that form on any other page. */
export const PAGES_IN_PHONE_FORM: Record<FormPlatform, readonly string[]> = {
  android: [
    "/src/routes/+layout.svelte",
    "/src/routes/(app)/+layout.svelte",
    "/src/routes/(app)/+page.svelte",
    "/src/routes/(app)/history/+page.svelte",
    "/src/routes/read/[book]/+page.svelte",
    "/src/lib/series/PickingTopBar.svelte",
    "/src/lib/series/PickingToolbar.svelte",
  ],
  ios: [
    "/src/routes/+layout.svelte",
    "/src/routes/first-launch/+page.svelte",
    "/src/routes/read/[book]/+page.svelte",
    ...globSync("src/routes/(app)/**/+*.svelte").map((file) => `/${file}`),
  ],
};

/** The text of the parts used in the phone's form, by the platform that uses them. */
export type FormSources = Partial<Record<FormPlatform, string>>;

const IN_PHONE_FORM =
  ":where([data-phone-form],[data-phone-form] :not([data-own-form],[data-own-form] *))";
const OUTSIDE_PHONE_FORM = `:not(${IN_PHONE_FORM})`;
/** The condition of a window too narrow for a page to hold the phone's form in. */
const TOO_NARROW_TO_HOLD = "@media not all and (min-width:600px)";
const FIRST_CLASS = /^\.((?:\\[0-9a-f]{1,6}\s?|\\.|[\w-])+)/iu;
const ESCAPE = /\\(?:([0-9a-f]{1,6})\s?|(.))/giu;
const PLATFORMS = /\[data-platform=([a-z]+)\]/gu;
const QUOTES = new Set(['"', "'"]);
const HOLDS_STYLE_RULES = /^@(?:media|supports|container|layer)\b/u;
const STYLESHEET = "/src/app.css";
const APP_FILE = /\/src\/(?!lib\/paraglide\/).*\.(?:svelte|ts)$/u;
const IMPORT = /\b(?:from|import)\s*\(?\s*["']([.#][^"']+)["']/gu;
const KEEPS_OWN_FORM = /\bkeepOwnForm\(\)/u;
const COMMENT_START = "/*";
const COMMENT_END = "*/";

function classOf(selector: string): string | undefined {
  return FIRST_CLASS.exec(selector)?.[1]?.replaceAll(
    ESCAPE,
    (_, code: string | undefined, character: string) =>
      code === undefined
        ? character
        : String.fromCodePoint(Number.parseInt(code, 16)),
  );
}

/** Whether a platform that can match a selector names its class in a part it draws in the phone's form. */
function isUsedInForm(
  selector: string,
  name: string,
  sources: FormSources,
): boolean {
  const named = [...selector.matchAll(PLATFORMS)].map(([, found]) => found);
  return Object.entries(sources).some(
    ([platform, text]) =>
      (named.length === 0 || named.includes(platform)) && text.includes(name),
  );
}

function isOnlyForPhoneForm(selector: string): boolean {
  return selector.replaceAll(OUTSIDE_PHONE_FORM, "").includes(IN_PHONE_FORM);
}

/** A selector's thrifty form, or nothing where no part of a page in the phone's form can match it. */
function thrifty(selector: string, sources: FormSources): string | undefined {
  if (!selector.includes(IN_PHONE_FORM)) {
    return selector;
  }
  const name = classOf(selector);
  if (name === undefined) {
    return selector;
  }
  const elsewhere = selector.replaceAll(OUTSIDE_PHONE_FORM, "");
  const isForPhoneForm = isOnlyForPhoneForm(selector);
  if (!isUsedInForm(selector, name, sources)) {
    return isForPhoneForm ? undefined : elsewhere;
  }
  return isForPhoneForm && elsewhere !== selector ? undefined : selector;
}

function endOf(styles: string, start: number, stops: string): number {
  let index = start;
  while (index < styles.length) {
    const character = styles[index] ?? "";
    if (character === "\\") {
      index += 2;
    } else if (character === "(" || character === "[") {
      index = closingOf(styles, index);
    } else if (QUOTES.has(character)) {
      index += 1;
      while (index < styles.length && styles[index] !== character) {
        index += styles[index] === "\\" ? 2 : 1;
      }
      index += 1;
    } else if (stops.includes(character)) {
      return index;
    } else {
      index += 1;
    }
  }
  return styles.length;
}

function endOfBlock(styles: string, open: number): number {
  let depth = 0;
  for (
    let index = endOf(styles, open, "{}");
    index < styles.length;
    index = endOf(styles, index + 1, "{}")
  ) {
    depth += styles[index] === "{" ? 1 : -1;
    if (depth === 0) {
      return index + 1;
    }
  }
  throw new Error("find the end of a block in the stylesheet");
}

interface Rule {
  readonly prelude: string;
  body: string;
}

/** Joins the rules of windows too narrow to hold the phone's form across the rules for that form between them, as no window ever meets both. */
function joinNarrowRules(rules: readonly Rule[]): Rule[] {
  const joined: Rule[] = [];
  let narrow: Rule | undefined;
  for (const rule of rules) {
    if (rule.prelude === TOO_NARROW_TO_HOLD) {
      if (narrow !== undefined) {
        narrow.body += rule.body;
        continue;
      }
      narrow = rule;
    } else if (
      rule.prelude.startsWith("@") ||
      !selectorList(rule.prelude).every(isOnlyForPhoneForm)
    ) {
      narrow = undefined;
    }
    joined.push(rule);
  }
  return joined;
}

/** Leaves out of a built stylesheet the phone's form of every class that `sources` never names, and joins the like conditions this brings together. */
export function thriftyStyles(styles: string, sources: FormSources): string {
  const kept: Rule[] = [];
  let index = 0;
  while (index < styles.length) {
    if (styles.startsWith(COMMENT_START, index)) {
      index = styles.indexOf(COMMENT_END, index) + COMMENT_END.length;
      continue;
    }
    const end = endOf(styles, index, "{;");
    if (styles[end] !== "{") {
      kept.push({ prelude: styles.slice(index, end + 1), body: "" });
      index = end + 1;
      continue;
    }
    const prelude = styles.slice(index, end);
    index = endOfBlock(styles, end);
    const body = styles.slice(end + 1, index - 1);
    if (HOLDS_STYLE_RULES.test(prelude)) {
      const inside = thriftyStyles(body, sources);
      const last = kept.at(-1);
      if (last?.prelude === prelude) {
        last.body += inside;
      } else if (inside !== "") {
        kept.push({ prelude, body: inside });
      }
      continue;
    }
    const selectors = prelude.startsWith("@")
      ? prelude
      : selectorList(prelude)
          .map((selector) => thrifty(selector, sources))
          .filter((selector) => selector !== undefined)
          .join(",");
    if (selectors !== "") {
      kept.push({ prelude: selectors, body });
    }
  }
  return joinNarrowRules(kept)
    .map(({ prelude, body }) =>
      prelude.endsWith(";") ? prelude : `${prelude}{${body}}`,
    )
    .join("");
}

/** Reads every file of the app that `pages` import, however far down, but on Android no part that keeps its own form. */
export async function sourcesOf(
  platform: FormPlatform,
  pages: readonly string[],
  resolve: (source: string, importer: string) => Promise<string | undefined>,
): Promise<string> {
  const read = new Map<string, string>();
  const waiting = [...pages];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (read.has(file) || !APP_FILE.test(file)) {
      continue;
    }
    const source = readFileSync(file, "utf8");
    if (
      platform === "android" &&
      file.endsWith(".svelte") &&
      KEEPS_OWN_FORM.test(source)
    ) {
      continue;
    }
    read.set(file, source);
    const importer = file;
    const imported = await Promise.all(
      [...source.matchAll(IMPORT)].map(([, name = ""]) =>
        resolve(name, importer),
      ),
    );
    waiting.push(...imported.filter((id) => id !== undefined));
  }
  return [...read.values()].join("\n");
}

/** Writes the phone's form only for the parts that pages held in it use, since a second copy of every rule would make each page read a third more stylesheet. */
export function thriftyPhoneForm(): Plugin {
  let root = "";
  return {
    name: "omnileaf:thrifty-phone-form",
    enforce: "pre",
    ...ON_THE_CLIENT_BUILD,
    configResolved(config) {
      root = config.root;
    },
    async transform(styles, id) {
      if (!id.endsWith(STYLESHEET)) {
        return undefined;
      }
      for (const part of [IN_PHONE_FORM, TOO_NARROW_TO_HOLD]) {
        if (!styles.includes(part)) {
          throw new Error(`find ${part} in ${id}`);
        }
      }
      const entries = await Promise.all(
        (["android", "ios"] as const).map(async (platform) => [
          platform,
          await sourcesOf(
            platform,
            PAGES_IN_PHONE_FORM[platform].map((page) => join(root, page)),
            async (name, importer) => {
              const found = await this.resolve(name, importer);
              return found?.id.split("?", 1)[0];
            },
          ),
        ]),
      );
      const sources = Object.fromEntries(entries) as FormSources;
      return { code: thriftyStyles(styles, sources), map: null };
    },
  };
}
