import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

import { KIT_SURFACE_PROJECTS } from "../visual/kit/kit-projects.ts";

const KIT_BASELINES = fileURLToPath(
  new URL("../visual/baselines/kit", import.meta.url),
);

function baselinesOf(project: string): string[] {
  return readdirSync(`${KIT_BASELINES}/${project}`).filter((file) =>
    file.endsWith(".png"),
  );
}

test("keeps no display mode baseline that draws exactly like the usual look", () => {
  const sameAsUsual = KIT_SURFACE_PROJECTS.flatMap(({ name, use }) =>
    use.displayMode === undefined
      ? []
      : baselinesOf(name)
          .filter((file) =>
            readFileSync(`${KIT_BASELINES}/${name}/${file}`).equals(
              readFileSync(`${KIT_BASELINES}/${use.kitPlatform}/${file}`),
            ),
          )
          .map((file) => `${name}/${file}`),
  );

  expect(sameAsUsual).toEqual([]);
});
