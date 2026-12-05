import { expect, test } from "vitest";

import { pinnedDigestOf } from "../visual/pinned-container.ts";

const DIGEST =
  "sha256:7852dc5a7d72f5fe458a597d690f6c42fbc8e9e26ddfa95f8e6ef552558d9bbf";
const IMAGE = `mcr.microsoft.com/playwright:v1.64.1-noble@${DIGEST}`;

test("reads the digest the image is pinned by", () => {
  expect(pinnedDigestOf(`${IMAGE}\n`)).toBe(DIGEST);
});

test.each([
  ["a tag alone", "mcr.microsoft.com/playwright:v1.64.1-noble"],
  ["a short digest", IMAGE.slice(0, -1)],
  ["a digest of another kind", IMAGE.replace("sha256:", "sha512:")],
  ["a digest that is not hex", IMAGE.replace(/.$/u, "g")],
  ["text after the digest", `${IMAGE} latest`],
])("refuses an image pinned by %s", (_, image) => {
  expect(() => pinnedDigestOf(image)).toThrow("by its sha256 digest");
});
