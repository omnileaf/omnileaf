import { expect, test } from "vitest";

import { captureEnvironment } from "./capture-environment";

test("refuses at once, without Screenshot mode, when commands cannot be counted again", async () => {
  const held: boolean[] = [];
  const environment = captureEnvironment({
    mode: {
      isOn: true,
      holdForReport: () => {
        held.push(true);
        return () => undefined;
      },
      reportMaskIsReady: () => Promise.resolve(true),
    },
    commands: { pending: 0, isCounting: false, startAfresh: () => false },
    listenForLibraryChanges: () => Promise.resolve(() => undefined),
    goTo: () => Promise.resolve(),
    goToReport: () => Promise.resolve(),
    sayRefused: () => undefined,
    isOwnScreenOpen: () => false,
  });
  const preparation = environment.prepareCapture();

  expect(await preparation.ready("picture")).toBe(false);

  expect([preparation.failure(), held]).toEqual(["unavailable", []]);
});

test("refuses while a picker the app opened may be in front of it", () => {
  const environment = captureEnvironment({
    mode: {
      isOn: false,
      holdForReport: () => () => undefined,
      reportMaskIsReady: () => Promise.resolve(true),
    },
    commands: { pending: 0, isCounting: true, startAfresh: () => true },
    listenForLibraryChanges: () => Promise.resolve(() => undefined),
    goTo: () => Promise.resolve(),
    goToReport: () => Promise.resolve(),
    sayRefused: () => undefined,
    isOwnScreenOpen: () => true,
  });

  expect(environment.refusal()).toBe("overlay");
});
