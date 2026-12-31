import { expect, test } from "vitest";

import {
  incomingFrames,
  outgoingFrames,
  screenMotion,
  screenStep,
  type StepTaken,
} from "./screen-transition";

const LIBRARY = "/(app)";
const BROWSE = "/(app)/browse";
const SETTINGS = "/(app)/settings";
const SERIES = "/(app)/series/[id]";
const DETAILS = "/(app)/series/[id]/details";
const EDIT_DETAILS = "/(app)/series/[id]/edit";
const SETTINGS_PAGE = "/(app)/settings/library";
const SEARCH = "/(app)/search";
const READER = "/read/[book]";

function step(taken: Partial<StepTaken>): ReturnType<typeof screenStep> {
  return screenStep({
    depthChange: 1,
    fromRoute: LIBRARY,
    toRoute: SERIES,
    isSamePath: false,
    isDrawnByGesture: false,
    isPassingThrough: false,
    isMadeByApp: false,
    ...taken,
  });
}

test.each([
  [LIBRARY, SERIES],
  [SERIES, DETAILS],
  [SETTINGS, SETTINGS_PAGE],
  [SEARCH, SERIES],
  [LIBRARY, SEARCH],
])("steps deeper from %s to %s", (fromRoute, toRoute) => {
  expect(step({ fromRoute, toRoute })).toBe("deeper");
});

test.each([
  [SERIES, LIBRARY],
  [DETAILS, SERIES],
  [SETTINGS_PAGE, SETTINGS],
])("steps back from %s to %s", (fromRoute, toRoute) => {
  expect(step({ depthChange: -1, fromRoute, toRoute })).toBe("back");
});

test.each([
  [LIBRARY, BROWSE],
  [SETTINGS_PAGE, LIBRARY],
])("switches tabs from %s to %s", (fromRoute, toRoute) => {
  expect(step({ fromRoute, toRoute })).toBe("across");
});

test("switches tabs from one tab straight to another, which takes the first one's place in history", () => {
  expect(step({ depthChange: 0, fromRoute: BROWSE, toRoute: SETTINGS })).toBe(
    "across",
  );
});

test.each([
  [BROWSE, LIBRARY],
  [LIBRARY, SERIES],
])("switches tabs going back from %s to %s", (fromRoute, toRoute) => {
  expect(step({ depthChange: -1, fromRoute, toRoute })).toBe("across");
});

test("leaves a jump of more than one step as it is", () => {
  expect(
    step({ depthChange: -2, fromRoute: SERIES, toRoute: LIBRARY }),
  ).toBeUndefined();
});

test("leaves a replace, which is how a redirect or the page itself moves, as it is", () => {
  expect(step({ depthChange: 0 })).toBeUndefined();
});

test("leaves the reader to its own motion", () => {
  expect(step({ toRoute: READER })).toBeUndefined();
  expect(
    step({ depthChange: -1, fromRoute: READER, toRoute: SERIES }),
  ).toBeUndefined();
});

test("leaves the full-screen editor, a dialog, to its own motion", () => {
  expect(step({ fromRoute: SERIES, toRoute: EDIT_DETAILS })).toBeUndefined();
  expect(
    step({ depthChange: -1, fromRoute: EDIT_DETAILS, toRoute: SERIES }),
  ).toBeUndefined();
});

test("leaves a back gesture to settle the screens it already drew", () => {
  expect(
    step({
      depthChange: -1,
      fromRoute: SERIES,
      toRoute: LIBRARY,
      isDrawnByGesture: true,
    }),
  ).toBeUndefined();
});

test("leaves a step taken only on the way to a replace as it is", () => {
  expect(
    step({
      depthChange: -1,
      fromRoute: SERIES,
      toRoute: LIBRARY,
      isPassingThrough: true,
    }),
  ).toBeUndefined();
});

test("leaves a page the app opened by itself as it is", () => {
  expect(step({ isMadeByApp: true })).toBeUndefined();
  expect(
    step({
      depthChange: -1,
      fromRoute: SERIES,
      toRoute: LIBRARY,
      isMadeByApp: true,
    }),
  ).toBeUndefined();
});

test("leaves a move within the same screen as it is", () => {
  expect(step({ isSamePath: true })).toBeUndefined();
});

test("leaves a step from or to an unknown page as it is", () => {
  expect(step({ fromRoute: null })).toBeUndefined();
  expect(step({ toRoute: null })).toBeUndefined();
});

test("slides when nothing holds motion back", () => {
  expect(
    screenMotion({
      isNavigationOn: true,
      prefersReducedMotion: false,
      systemMotion: undefined,
    }),
  ).toBe("shared-axis");
});

test("cross-fades under the browser's reduced motion", () => {
  expect(
    screenMotion({
      isNavigationOn: true,
      prefersReducedMotion: true,
      systemMotion: undefined,
    }),
  ).toBe("fade");
});

test("keeps still once the phone removes animations, whatever the browser says", () => {
  expect(
    screenMotion({
      isNavigationOn: true,
      prefersReducedMotion: false,
      systemMotion: "removed",
    }),
  ).toBe("none");
});

test("slides when the phone keeps animations, whatever the browser says", () => {
  expect(
    screenMotion({
      isNavigationOn: true,
      prefersReducedMotion: true,
      systemMotion: "kept",
    }),
  ).toBe("shared-axis");
});

test("keeps still with the Navigation animations off", () => {
  expect(
    screenMotion({
      isNavigationOn: false,
      prefersReducedMotion: false,
      systemMotion: "kept",
    }),
  ).toBe("none");
  expect(
    screenMotion({
      isNavigationOn: false,
      prefersReducedMotion: true,
      systemMotion: undefined,
    }),
  ).toBe("none");
});

test("brings the deeper screen in from the end side and fades it in", () => {
  expect(incomingFrames("shared-axis", "deeper", "ltr")).toEqual([
    { translate: "30px", opacity: 0 },
    { translate: "0px", opacity: 1 },
  ]);
});

test("brings the screen beneath back in from the start side", () => {
  expect(incomingFrames("shared-axis", "back", "ltr")).toEqual([
    { translate: "-30px", opacity: 0 },
    { translate: "0px", opacity: 1 },
  ]);
});

test("mirrors the slide in right-to-left languages", () => {
  expect(incomingFrames("shared-axis", "deeper", "rtl")[0]).toEqual({
    translate: "-30px",
    opacity: 0,
  });
  expect(outgoingFrames("shared-axis", "deeper", "rtl").slide).toEqual([
    { translate: "0px" },
    { translate: "30px" },
  ]);
});

test("slides the leaving screen the same way as the one arriving", () => {
  expect(outgoingFrames("shared-axis", "deeper", "ltr")).toEqual({
    slide: [{ translate: "0px" }, { translate: "-30px" }],
    fade: [{ opacity: 1 }, { opacity: 0 }],
  });
  expect(outgoingFrames("shared-axis", "back", "ltr").slide).toEqual([
    { translate: "0px" },
    { translate: "30px" },
  ]);
});

test("only fades both screens under reduced motion", () => {
  expect(incomingFrames("fade", "deeper", "ltr")).toEqual([
    { opacity: 0 },
    { opacity: 1 },
  ]);
  expect(outgoingFrames("fade", "back", "ltr")).toEqual({
    slide: undefined,
    fade: [{ opacity: 1 }, { opacity: 0 }],
  });
});
