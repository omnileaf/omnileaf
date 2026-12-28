import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { listedTests, unlistedSpecs } from "./shard-test-list.ts";

const {
  positionals: [listings, ...specs],
} = parseArgs({ allowPositionals: true });

if (listings === undefined || specs.length === 0) {
  throw new Error(
    "Usage: node tests/check-named-specs.ts <folder of the groups' playwright --list json> <spec>...",
  );
}

const tests = ["rest", "screens"].flatMap((group) =>
  listedTests(
    JSON.parse(readFileSync(join(listings, `${group}.json`), "utf8")),
  ),
);
const missing = unlistedSpecs(specs, tests);

for (const spec of missing) {
  console.error(`Neither group lists a test of ${spec}`);
}
if (missing.length > 0) {
  process.exitCode = 1;
}
