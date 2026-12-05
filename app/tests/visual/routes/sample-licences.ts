import type { Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";

import type { LicenceCatalogue } from "../../../src/lib/licences/catalogue.ts";

const SAMPLE_TEXT = {
  licence: "MIT",
  text: "Sample licence text, drawn in place of the shipped packages' own.",
};

const SAMPLE_CRATE = {
  name: "sample-crate",
  version: "1.0.0",
  licence: "MIT",
  texts: [0],
} as const;

export const SAMPLE_CRATE_NAME = SAMPLE_CRATE.name;

export const SAMPLE_CRATE_LICENCE = `/settings/about/licences/rust/${SAMPLE_CRATE.name}@${SAMPLE_CRATE.version}`;

const RUST: LicenceCatalogue = {
  packages: [
    SAMPLE_CRATE,
    {
      name: "sample-crate-with-a-longer-name",
      version: "2.3.1",
      licence: "MIT OR Apache-2.0",
      texts: [0],
    },
  ],
  texts: [SAMPLE_TEXT],
};

const JAVASCRIPT: LicenceCatalogue = {
  packages: [
    {
      name: "@sample/scoped-package",
      version: "0.4.2",
      licence: "MIT",
      texts: [0],
    },
    { name: "sample-package", version: "1.0.0", licence: "MIT", texts: [0] },
  ],
  texts: [SAMPLE_TEXT],
};

const BUILT_CHUNKS = new URL(
  "../../../build/_app/immutable/chunks/",
  import.meta.url,
);
const CATALOGUE_EXPORTS = /export\s*\{[^}]*\bas packages\b[^}]*\bas texts\b/u;
const SCOPED_PACKAGE = /name:\s*["'`]@/u;

function moduleOf(catalogue: LicenceCatalogue): string {
  const json = JSON.stringify(catalogue);
  return `const catalogue = ${json};\nexport const packages = catalogue.packages;\nexport const texts = catalogue.texts;\nexport default catalogue;\n`;
}

function catalogueChunks(): ReadonlyMap<string, LicenceCatalogue> {
  const chunks = new Map(
    readdirSync(BUILT_CHUNKS)
      .filter((name) => name.endsWith(".js"))
      .flatMap((name): [string, LicenceCatalogue][] => {
        const body = readFileSync(new URL(name, BUILT_CHUNKS), "utf8");
        if (!CATALOGUE_EXPORTS.test(body)) {
          return [];
        }
        return [[name, SCOPED_PACKAGE.test(body) ? JAVASCRIPT : RUST]];
      }),
  );
  const catalogues = new Set(chunks.values());
  if (
    chunks.size !== 2 ||
    !catalogues.has(RUST) ||
    !catalogues.has(JAVASCRIPT)
  ) {
    throw new Error(
      `expected the Rust and the JavaScript licence catalogue among the built chunks, found ${String(chunks.size)} catalogues`,
    );
  }
  return chunks;
}

let builtCatalogues: ReadonlyMap<string, LicenceCatalogue> | undefined;

/** The licence catalogues are bundled under hashed chunk names, so they are found by their exports in the build the preview serves and swapped for sample packages that no dependency update changes. */
export async function serveSampleLicences(page: Page): Promise<void> {
  builtCatalogues ??= catalogueChunks();
  for (const [name, catalogue] of builtCatalogues) {
    await page.route(`**/_app/immutable/chunks/${name}`, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: moduleOf(catalogue),
      }),
    );
  }
}
