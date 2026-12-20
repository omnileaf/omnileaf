import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import Harness from "./AboutPageHarness.svelte";

const PROPS = {
  data: {
    appInfo: {
      version: "1.2.3",
      platform: "linux" as const,
      sourceCode: "repo.example.org/omnileaf",
      isDevelopmentBuild: false,
      windowBackdrop: "none" as const,
      checksForUpdates: false,
    },
    isFirstLaunch: false,
    libraryProblem: null,
    homeArrival: null,
    pageToRestore: undefined,
    whatsNew: { installed: null, earlier: [] },
  },
  params: {},
};

test("shows the app version it was given", async () => {
  const screen = await render(Harness, PROPS);

  await expect
    .element(screen.getByText(/^Version 1\.2\.3( · |$)/))
    .toBeVisible();
});
