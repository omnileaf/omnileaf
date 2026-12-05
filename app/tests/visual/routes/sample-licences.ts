import type { Page } from "@playwright/test";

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

const CATALOGUE_EXPORTS = /export\s*\{[^}]*\bas packages\b[^}]*\bas texts\b/u;
const SCOPED_PACKAGE = /name:\s*["'`]@/u;

function moduleOf(catalogue: LicenceCatalogue): string {
  const json = JSON.stringify(catalogue);
  return `const catalogue = ${json};\nexport const packages = catalogue.packages;\nexport const texts = catalogue.texts;\nexport default catalogue;\n`;
}

/** The licence catalogues are bundled under hashed chunk names, so they are known by their exports and swapped for sample packages that no dependency update changes. */
export async function serveSampleLicences(page: Page): Promise<void> {
  await page.route("**/_app/immutable/chunks/*.js", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (!CATALOGUE_EXPORTS.test(body)) {
      await route.fulfill({ response, body });
      return;
    }
    await route.fulfill({
      response,
      body: moduleOf(SCOPED_PACKAGE.test(body) ? JAVASCRIPT : RUST),
    });
  });
}
