import { byCodePoint } from "../src/lib/licences/order.ts";

export interface IconArtwork {
  readonly set: string;
  readonly name: string;
}

interface IconEntry {
  readonly name: string;
  readonly lucide: string;
  readonly material: string;
  readonly materialFilled: string | undefined;
  readonly framework7: string | undefined;
  readonly framework7Filled: string | undefined;
}

interface PlatformArtwork {
  readonly platform: string;
  readonly plain: IconArtwork;
  readonly filled: IconArtwork | undefined;
}

const PRINT_WIDTH = 80;

const ICON_FIELDS: ReadonlySet<string> = new Set([
  "lucide",
  "material",
  "materialFilled",
  "framework7",
  "framework7Filled",
]);

const BASE_RULE = `[data-icon] {
  display: inline-block;
  flex-shrink: 0;
  background-color: currentColor;
  mask: var(--icon) center / contain no-repeat;
  forced-color-adjust: none;
}
`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function requireName(icon: string, value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`Icon "${icon}" needs a ${field} name.`);
  }
  return value;
}

function parseMap(map: unknown): readonly IconEntry[] {
  if (!isRecord(map)) {
    throw new Error("The icon map must be an object of icons.");
  }
  return Object.entries(map)
    .sort(([a], [b]) => byCodePoint(a, b))
    .map(([name, raw]) => {
      if (!isRecord(raw)) {
        throw new Error(`Icon "${name}" must be an object.`);
      }
      const unknown = Object.keys(raw).find((key) => !ICON_FIELDS.has(key));
      if (unknown !== undefined) {
        throw new Error(`Icon "${name}" has an unknown field, ${unknown}.`);
      }
      return {
        name,
        lucide: requireName(name, raw.lucide, "lucide"),
        material: requireName(name, raw.material, "material"),
        materialFilled: optionalString(raw.materialFilled),
        framework7: optionalString(raw.framework7),
        framework7Filled: optionalString(raw.framework7Filled),
      };
    });
}

function artworkOf(
  set: string,
  name: string | undefined,
): IconArtwork | undefined {
  return name === undefined ? undefined : { set, name };
}

function platformArtwork(icon: IconEntry): readonly PlatformArtwork[] {
  return [
    {
      platform: "ios",
      plain: artworkOf("framework7", icon.framework7) ?? {
        set: "lucide/light",
        name: icon.lucide,
      },
      filled: artworkOf("framework7", icon.framework7Filled),
    },
    {
      platform: "android",
      plain: { set: "material-symbols", name: icon.material },
      filled: artworkOf("material-symbols", icon.materialFilled),
    },
  ];
}

/** Reads one piece of artwork's SVG text, for the Android stylesheet that inlines it. */
export type ReadArtwork = (artwork: IconArtwork) => string;

const ANDROID = "android";
const URL_UNSAFE = /[%#<>?[\\\]^`{|}]/gu;

export function svgDataUri(svg: string): string {
  const text = svg.trim().replace(/\s+/gu, " ").replaceAll('"', "'");
  return `data:image/svg+xml,${text.replace(URL_UNSAFE, encodeURIComponent)}`;
}

function rule(selector: string, artwork: IconArtwork): string {
  return `${selector} {\n  --icon: url("./${artwork.set}/${artwork.name}.svg");\n}\n`;
}

function inlineRule(selector: string, svg: string): string {
  return `  ${selector} {\n    --icon: url("${svgDataUri(svg)}");\n  }\n`;
}

function sharedRules(icon: IconEntry): readonly string[] {
  const own = `[data-icon="${icon.name}"]`;
  return [
    rule(own, { set: "lucide", name: icon.lucide }),
    ...platformArtwork(icon)
      .filter(({ platform }) => platform !== ANDROID)
      .flatMap(({ platform, plain, filled }) => {
        const scoped = `:root[data-platform="${platform}"] ${own}`;
        return filled === undefined
          ? [rule(scoped, plain)]
          : [rule(scoped, plain), rule(`${scoped}[data-filled]`, filled)];
      }),
  ];
}

/** A glyph drawn for a Lucide import is filled inside a pressed button, as the Android designs fill a pressed button's or a reader quick item's, though never a pressed chip's. */
function filledSelector(scoped: string, own: string): string {
  return `${scoped}[data-filled],\n  :root[data-platform="${ANDROID}"] button[aria-pressed="true"]:not([data-toggle-root]) ${own}[data-lucide-size]`;
}

function androidRules(icon: IconEntry, read: ReadArtwork): readonly string[] {
  const own = `[data-icon="${icon.name}"]`;
  const scoped = `:root[data-platform="${ANDROID}"] ${own}`;
  return platformArtwork(icon)
    .filter(({ platform }) => platform === ANDROID)
    .flatMap(({ plain, filled }) =>
      filled === undefined
        ? [inlineRule(scoped, read(plain))]
        : [
            inlineRule(scoped, read(plain)),
            inlineRule(filledSelector(scoped, own), read(filled)),
          ],
    );
}

function androidFile(icons: readonly IconEntry[], read: ReadArtwork): string {
  return `@layer base {\n${icons
    .flatMap((icon) => androidRules(icon, read))
    .join("\n")}}\n`;
}

function namesFile(icons: readonly IconEntry[]): string {
  const quoted = icons.map((icon) => `"${icon.name}"`);
  const oneLine = `export const ICON_NAMES = [${quoted.join(", ")}] as const;`;
  const list =
    oneLine.length <= PRINT_WIDTH
      ? oneLine
      : `export const ICON_NAMES = [\n${quoted.map((name) => `  ${name},\n`).join("")}] as const;`;
  return `${list}\n\nexport type IconName = (typeof ICON_NAMES)[number];\n`;
}

export function renderIconFiles(
  map: unknown,
  read: ReadArtwork,
): ReadonlyMap<string, string> {
  const icons = parseMap(map);
  return new Map([
    ["icons.css", [BASE_RULE, ...icons.flatMap(sharedRules)].join("\n")],
    ["material-symbols/android-icons.css", androidFile(icons, read)],
    ["names.ts", namesFile(icons)],
  ]);
}

export function iconArtwork(map: unknown): readonly IconArtwork[] {
  const all = parseMap(map).flatMap((icon) => [
    { set: "lucide", name: icon.lucide },
    ...platformArtwork(icon).flatMap(({ plain, filled }) =>
      filled === undefined ? [plain] : [plain, filled],
    ),
  ]);
  const unique = new Map(all.map((art) => [`${art.set}/${art.name}`, art]));
  return [...unique.values()].sort(
    (a, b) => byCodePoint(a.set, b.set) || byCodePoint(a.name, b.name),
  );
}
