import { expect, test } from "vitest";

import type { BackGestureStep } from "./back-preview";
import {
  type AfterDelay,
  closesOnBackFollowedBy,
  closesOnBackIn,
  GIVE_BACK_SETTLES_MS,
  mustLeaveOverlaysBefore,
  optionsToCarry,
  OverlayBack,
  type PageHistory,
  type PageNavigation,
} from "./overlay-back";

function pageHistory() {
  const listeners = new Set<(landing: Event) => void>();
  const entries = { pushed: 0, backed: 0, steps: [] as number[] };
  const page = { isOnOverlayEntry: true, level: 0, isStepping: false };
  const history: PageHistory = {
    push: () => {
      entries.pushed += 1;
      page.level += 1;
      const { level } = page;
      return {
        isOnPage: () => page.isOnOverlayEntry,
        isReached: () => page.level >= level,
        returnToPage: () => undefined,
      };
    },
    back: (steps) => {
      entries.backed += steps;
      entries.steps.push(steps);
    },
    isStepping: () => page.isStepping,
    onBack: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    history,
    entries,
    navigateAway: () => {
      page.isOnOverlayEntry = false;
    },
    listening: () => listeners.size,
    depth: () => page.level,
    steps: (isStepping: boolean) => {
      page.isStepping = isStepping;
    },
    goBack: (steps = 1) => {
      const landing = new Event("popstate");
      page.level -= steps;
      for (const listener of listeners) {
        listener(landing);
      }
      return landing;
    },
  };
}

function fakeDelays() {
  const timers: { due: number; run: () => void; isCancelled: boolean }[] = [];
  const clock = { now: 0 };
  return {
    after: (ms: number, run: () => void) => {
      const timer = { due: clock.now + ms, run, isCancelled: false };
      timers.push(timer);
      return () => {
        timer.isCancelled = true;
      };
    },
    pass: (ms: number) => {
      clock.now += ms;
      for (const timer of timers) {
        if (!timer.isCancelled && timer.due <= clock.now) {
          timer.isCancelled = true;
          timer.run();
        }
      }
    },
  };
}

function overlayBack(isOn = true, after?: AfterDelay) {
  const page = pageHistory();
  const told = { count: 0 };
  const overlays = new OverlayBack(
    page.history,
    () => {
      told.count += 1;
    },
    () => isOn,
    after,
  );
  return { overlays, page, told };
}

test("holds one history entry while an overlay is open", () => {
  const { overlays, page, told } = overlayBack();

  overlays.hold(() => undefined);

  expect(page.entries).toMatchObject({ pushed: 1, backed: 0 });
  expect(told.count).toBe(1);
});

test("closes the overlay when the page goes back, and gives no entry back", () => {
  const { overlays, page } = overlayBack();
  let closed = 0;
  const release = overlays.hold(() => {
    closed += 1;
  });

  page.goBack();
  release();

  expect(closed).toBe(1);
  expect(page.entries.backed).toBe(0);
  expect(page.listening()).toBe(0);
});

test("gives its entry back when the overlay closes some other way", async () => {
  const { overlays, page, told } = overlayBack();
  const release = overlays.hold(() => undefined);

  release();
  await Promise.resolve();

  expect(page.entries).toMatchObject({ pushed: 1, backed: 1 });
  expect(told.count).toBe(2);
});

test("keeps the page it navigated to when the overlay closes after the navigation", () => {
  const { overlays, page } = overlayBack();
  const release = overlays.hold(() => undefined);

  page.navigateAway();
  release();

  expect(page.entries).toMatchObject({ pushed: 1, backed: 0 });
  expect(page.listening()).toBe(0);
});

test("ignores the page going back for its own entry", () => {
  const { overlays, page } = overlayBack();
  let closed = 0;
  overlays.hold(() => {
    closed += 1;
  })();
  const reopened = overlays.hold(() => {
    closed += 1;
  });

  page.goBack();

  expect(closed).toBe(0);
  reopened();
});

test("closes only the overlay opened last", () => {
  const { overlays, page } = overlayBack();
  const closed: string[] = [];
  overlays.hold(() => closed.push("sheet"));
  overlays.hold(() => closed.push("dialog"));

  page.goBack();

  expect(closed).toEqual(["dialog"]);
});

test("asks for no entry more once what is open over the page has moved down a step", async () => {
  const { overlays, page } = overlayBack();
  const closed: string[] = [];
  const holdNamed = (name: string) => {
    const release = overlays.hold(() => {
      closed.push(name);
      release();
    });
    return release;
  };
  const menuCloses = holdNamed("menu");
  holdNamed("view");
  holdNamed("panel");
  menuCloses();
  await Promise.resolve();
  page.goBack();
  holdNamed("settings");

  page.goBack();
  page.goBack();
  page.goBack();

  expect(closed).toEqual(["settings", "panel", "view"]);
  expect(page.entries).toEqual({ pushed: 4, backed: 1, steps: [1] });
});

test("keeps an entry for what stays open when two Backs land as one and close what is over and under it", async () => {
  const { overlays, page } = overlayBack();
  const closed: string[] = [];
  const lowestCloses = overlays.hold(() => undefined);
  const middleCloses = overlays.hold(() => {
    closed.push("middle");
    middleCloses();
  });
  const topmostCloses = overlays.hold(() => {
    topmostCloses();
    lowestCloses();
  });

  page.goBack(2);
  await Promise.resolve();

  expect(page.depth() - page.entries.backed).toBe(1);
  page.goBack();
  expect(closed).toEqual(["middle"]);
});

test("keeps an entry each for a sheet opened from a menu and the question it asks when Back leaves it open", async () => {
  const { overlays, page } = overlayBack();
  const closed: string[] = [];
  const hold = (name: string, onBack: () => void) =>
    overlays.hold(
      () => {
        closed.push(name);
        onBack();
      },
      undefined,
      () => name === "sheet",
    );
  const menuCloses = hold("menu", () => undefined);
  hold("sheet", () => {
    const questionCloses = hold("question", () => {
      questionCloses();
    });
  });
  menuCloses();
  await Promise.resolve();
  page.goBack();

  page.goBack();
  const whileAsking = page.depth();
  page.goBack();
  const onceAnswered = page.depth();
  page.goBack();

  expect(closed).toEqual(["sheet", "question", "sheet"]);
  expect([whileAsking, onceAnswered]).toEqual([2, 1]);
});

test("holds nothing where the platform does not follow the page's history", () => {
  const { overlays, page, told } = overlayBack(false);

  const release = overlays.hold(() => undefined);
  release();

  expect(page.entries).toMatchObject({ pushed: 0, backed: 0 });
  expect(told.count).toBe(0);
});

test("settles at once when no overlay holds an entry", async () => {
  const { overlays, page } = overlayBack();

  await overlays.giveBack();

  expect(page.entries.backed).toBe(0);
});

test("gives an open overlay's entry back and settles once the page has gone back", async () => {
  const { overlays, page } = overlayBack();
  overlays.hold(() => undefined);
  const settled = { isDone: false };

  const giving = overlays.giveBack().then(() => {
    settled.isDone = true;
  });
  await Promise.resolve();

  expect(page.entries.backed).toBe(1);
  expect(settled.isDone).toBe(false);

  page.goBack();
  await giving;

  expect(settled.isDone).toBe(true);
});

test("gives an entry back only once when its overlay closes afterwards", async () => {
  const { overlays, page } = overlayBack();
  const release = overlays.hold(() => undefined);
  const giving = overlays.giveBack();
  page.goBack();
  await giving;

  release();

  expect(page.entries.backed).toBe(1);
  expect(page.listening()).toBe(0);
});

test("leaves an overlay drawn anew while its entry is on its way back, too", async () => {
  const { overlays, page } = overlayBack();
  const release = overlays.hold(() => undefined);
  const settled = { isDone: false };

  const leaving = overlays.leave().then(() => {
    settled.isDone = true;
  });
  release();
  overlays.hold(() => undefined);
  page.goBack();
  await expect.poll(() => page.entries.backed).toBe(2);

  expect(settled.isDone).toBe(false);
  expect(page.entries.pushed).toBe(2);

  page.goBack();
  await leaving;

  expect(overlays.mustGiveBackBeforeLeaving()).toBe(false);
});

test("must give back before leaving only while an overlay is open or its entry's step back is on its way", () => {
  const { overlays, page } = overlayBack();
  const before = overlays.mustGiveBackBeforeLeaving();

  const release = overlays.hold(() => undefined);
  const whileOpen = overlays.mustGiveBackBeforeLeaving();
  void overlays.giveBack();
  const whileSteppingBack = overlays.mustGiveBackBeforeLeaving();
  page.goBack();
  const onceLanded = overlays.mustGiveBackBeforeLeaving();
  release();

  expect([before, whileOpen, whileSteppingBack, onceLanded]).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

test("never must give back when the page does not follow history for back", () => {
  const { overlays } = overlayBack(false);

  overlays.hold(() => undefined);

  expect(overlays.mustGiveBackBeforeLeaving()).toBe(false);
});

test("must give back before leaving while its own step back is on its way and an overlay waits for its entry", () => {
  const { overlays } = overlayBack();
  const releaseSheet = overlays.hold(() => undefined);
  releaseSheet();

  overlays.hold(() => undefined);

  expect(overlays.mustGiveBackBeforeLeaving()).toBe(true);
});

test("holds a new entry only once its own step back for the last overlay has landed", async () => {
  const { overlays, page } = overlayBack();
  let closed = 0;
  const releaseSheet = overlays.hold(() => undefined);
  releaseSheet();
  await Promise.resolve();

  overlays.hold(() => {
    closed += 1;
  });
  const pushedWhileStepping = page.entries.pushed;
  page.goBack();
  const pushedOnceLanded = page.entries.pushed;
  page.goBack();

  expect([pushedWhileStepping, pushedOnceLanded]).toEqual([1, 2]);
  expect(closed).toBe(1);
});

test("settles a give-back once its last step back lands, never pushing the overlay that waited for an entry", async () => {
  const { overlays, page } = overlayBack();
  const releaseSheet = overlays.hold(() => undefined);
  releaseSheet();
  await Promise.resolve();
  overlays.hold(() => undefined);
  const settled = { isDone: false };

  const giving = overlays.giveBack().then(() => {
    settled.isDone = true;
  });
  await Promise.resolve();
  const settledBeforeLanding = settled.isDone;
  page.goBack();
  await giving;

  expect(settledBeforeLanding).toBe(false);
  expect(page.entries).toMatchObject({ pushed: 1, backed: 1 });
});

test("will take back only while an overlay's entry is open and not yet gone back to", () => {
  const { overlays, page } = overlayBack();
  const before = overlays.willTakeBack();

  const release = overlays.hold(() => undefined);
  const whileOpen = overlays.willTakeBack();
  page.goBack();
  const onceBackedTo = overlays.willTakeBack();
  release();

  expect([before, whileOpen, onceBackedTo]).toEqual([false, true, false]);
});

test("will not take back once its overlay closes some other way", () => {
  const { overlays } = overlayBack();
  const release = overlays.hold(() => undefined);

  release();

  expect(overlays.willTakeBack()).toBe(false);
});

test("will not take back once the page has navigated away from the overlay's entry", () => {
  const { overlays, page } = overlayBack();
  overlays.hold(() => undefined);

  page.navigateAway();

  expect(overlays.willTakeBack()).toBe(false);
});

test("never will take back when the page does not follow history for back", () => {
  const { overlays } = overlayBack(false);

  overlays.hold(() => undefined);

  expect(overlays.willTakeBack()).toBe(false);
});

const STARTED: BackGestureStep = {
  kind: "started",
  at: { progress: 0, edge: "left", touchY: 0.5 },
};
const MOVED: BackGestureStep = { ...STARTED, kind: "moved" };
const ENDED: BackGestureStep = { kind: "ended" };

function follower() {
  const steps: BackGestureStep[] = [];
  return {
    steps,
    follow: (step: BackGestureStep) => {
      steps.push(step);
    },
  };
}

test("hands a gesture's steps to the overlay that takes back", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  overlays.hold(() => undefined, sheet);

  overlays.followBack(STARTED);
  overlays.followBack(MOVED);
  overlays.followBack(ENDED);

  expect(sheet.steps).toEqual([STARTED, MOVED, ENDED]);
});

test("hands a gesture only to the overlay opened last", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  const nextSheet = follower();
  overlays.hold(() => undefined, sheet);
  overlays.hold(() => undefined, nextSheet);

  overlays.followBack(STARTED);

  expect([sheet.steps, nextSheet.steps]).toEqual([[], [STARTED]]);
});

test("hands a gesture to no one when the overlay opened last has nothing to follow it", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  overlays.hold(() => undefined, sheet);
  overlays.hold(() => undefined);

  overlays.followBack(STARTED);
  overlays.followBack(MOVED);

  expect(sheet.steps).toEqual([]);
});

test("keeps handing a gesture to the overlay it started on when another opens in the middle of it", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  overlays.hold(() => undefined, sheet);
  overlays.followBack(STARTED);
  overlays.hold(() => undefined, follower());

  overlays.followBack(MOVED);
  overlays.followBack(ENDED);

  expect(sheet.steps).toEqual([STARTED, MOVED, ENDED]);
});

test("picks the overlay afresh for the next gesture", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  const nextSheet = follower();
  overlays.hold(() => undefined, sheet);
  overlays.followBack(STARTED);
  overlays.followBack(ENDED);
  overlays.hold(() => undefined, nextSheet);

  overlays.followBack(STARTED);

  expect([sheet.steps.length, nextSheet.steps]).toEqual([2, [STARTED]]);
});

test("hands nothing to an overlay once it has closed", () => {
  const { overlays } = overlayBack();
  const sheet = follower();
  const release = overlays.hold(() => undefined, sheet);
  release();

  overlays.followBack(STARTED);

  expect(sheet.steps).toEqual([]);
});

test("tells a follower its overlay is gone once the overlay's element goes", () => {
  const gone = { count: 0 };
  const attach = closesOnBackFollowedBy({
    follow: () => undefined,
    gone: () => {
      gone.count += 1;
    },
  });

  const detach = attach(document.createElement("div"));
  const before = gone.count;
  detach?.();

  expect([before, gone.count]).toEqual([0, 1]);
});

const SERIES_ROUTE = "/(app)/series/[id]";
const SETTINGS_ROUTE = "/(app)/settings";

function navigation(
  type: PageNavigation["type"],
  toPath: string,
  routeId: string | null = SERIES_ROUTE,
): PageNavigation {
  return {
    type,
    from: { url: new URL("https://app.test/history") },
    to: { url: new URL(`https://app.test${toPath}`), route: { id: routeId } },
  };
}

function holding(isHolding: boolean) {
  const { overlays } = overlayBack();
  if (isHolding) {
    overlays.hold(() => undefined);
  }
  return overlays;
}

test("must leave an overlay's entry before a program navigates to another page", () => {
  expect(
    mustLeaveOverlaysBefore(navigation("goto", "/series/1"), holding(true)),
  ).toBe(true);
});

test("must leave an overlay's entry before a link to a page outside the app's tabs", () => {
  expect(
    mustLeaveOverlaysBefore(
      navigation("link", "/read/1", "/read/[book]"),
      holding(true),
    ),
  ).toBe(true);
});

test("must leave an overlay's entry before a form leaves the page", () => {
  expect(
    mustLeaveOverlaysBefore(navigation("form", "/search"), holding(true)),
  ).toBe(true);
});

test("leaves a link into the app's tabs to the guard that plans the history", () => {
  expect(
    mustLeaveOverlaysBefore(
      navigation("link", "/settings", SETTINGS_ROUTE),
      holding(true),
    ),
  ).toBe(false);
});

test("leaves an overlay's entry alone when the page stays the same", () => {
  expect(
    mustLeaveOverlaysBefore(
      navigation("goto", "/history?q=blue"),
      holding(true),
    ),
  ).toBe(false);
});

test("leaves an overlay's entry alone for a step in the history", () => {
  expect(
    mustLeaveOverlaysBefore(navigation("popstate", "/"), holding(true)),
  ).toBe(false);
});

test("leaves a navigation alone when no overlay holds an entry", () => {
  expect(
    mustLeaveOverlaysBefore(navigation("goto", "/series/1"), holding(false)),
  ).toBe(false);
});

test("gives the entries of overlays that close together back with one step", async () => {
  const { overlays, page } = overlayBack();
  const releaseSheet = overlays.hold(() => undefined);
  const releaseMenu = overlays.hold(() => undefined);

  releaseMenu();
  releaseSheet();
  await Promise.resolve();

  expect(page.entries.steps).toEqual([2]);
});

test("gives every held entry back with one step when the page leaves", async () => {
  const { overlays, page } = overlayBack();
  overlays.hold(() => undefined);
  overlays.hold(() => undefined);
  const settled = { isDone: false };

  const giving = overlays.giveBack().then(() => {
    settled.isDone = true;
  });
  page.goBack();
  await giving;

  expect(page.entries.steps).toEqual([2]);
  expect(settled.isDone).toBe(true);
});

test("settles a give-back whose step never lands, and lets the page navigate", async () => {
  const delays = fakeDelays();
  const { overlays } = overlayBack(true, delays.after);
  overlays.hold(() => undefined);
  const settled = { isDone: false };
  const giving = overlays.giveBack().then(() => {
    settled.isDone = true;
  });

  const before = overlays.mustGiveBackBeforeLeaving();
  delays.pass(GIVE_BACK_SETTLES_MS);
  await giving;

  expect(before).toBe(true);
  expect(settled.isDone).toBe(true);
  expect(overlays.mustGiveBackBeforeLeaving()).toBe(false);
});

const STARTED_ACROSS = {
  href: "https://app.test/series/1",
  options: undefined,
  isAcrossOverlays: true,
  isMadeByApp: false,
};

test("leaves a navigation that was started to go across overlays alone", () => {
  expect(
    mustLeaveOverlaysBefore(
      navigation("goto", "/series/1"),
      holding(true),
      STARTED_ACROSS,
    ),
  ).toBe(false);
});

test("carries a goto's own options to the navigation that follows its give-back", () => {
  const started = {
    href: "https://app.test/",
    options: { state: { libraryTag: "Sea" } },
    isAcrossOverlays: false,
    isMadeByApp: false,
  };

  expect(optionsToCarry(navigation("goto", "/"), started)).toEqual({
    state: { libraryTag: "Sea" },
  });
});

test("carries a link's own attributes to the navigation that follows its give-back", () => {
  const link = document.createElement("a");
  link.setAttribute("data-sveltekit-replacestate", "");
  const event = new MouseEvent("click");
  link.dispatchEvent(event);

  expect(
    optionsToCarry({ ...navigation("link", "/series/1"), event }, undefined),
  ).toEqual({ replace: true });
});

test("carries no options for a form", () => {
  expect(
    optionsToCarry(navigation("form", "/search"), undefined),
  ).toBeUndefined();
});

test("must leave a closed overlay's entry before a navigation, and gives it back once, though the navigation comes before the step back is made", async () => {
  const { overlays, page } = overlayBack();
  const release = overlays.hold(() => undefined);
  release();

  const mustLeave = mustLeaveOverlaysBefore(
    navigation("goto", "/series/1"),
    overlays,
  );
  const giving = overlays.giveBack();
  await Promise.resolve();
  page.goBack();
  await giving;

  expect(mustLeave).toBe(true);
  expect(page.entries.steps).toEqual([1]);
});

async function settle(): Promise<void> {
  for (let tick = 0; tick < 10; tick += 1) {
    await Promise.resolve();
  }
}

function openedOverlay(closesOnEscape = true) {
  const { overlays, page } = overlayBack();
  const element = document.createElement("div");
  element.dataset["state"] = "open";
  element.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && closesOnEscape) {
      element.dataset["state"] = "closed";
    }
  });
  const detach = closesOnBackIn(overlays)(element);
  return {
    overlays,
    page,
    element,
    detach: () => {
      detach?.();
    },
    startClosing: () => {
      element.dataset["state"] = "closed";
    },
    reopen: () => {
      element.dataset["state"] = "open";
    },
  };
}

test("gives an overlay's entry back as its closing starts, before it unmounts", async () => {
  const { page, startClosing } = openedOverlay();

  startClosing();
  await settle();

  expect(page.entries.steps).toEqual([1]);
});

test("gives nothing more back when an overlay that started closing unmounts", async () => {
  const { page, startClosing, detach } = openedOverlay();

  startClosing();
  await settle();
  detach();
  await settle();

  expect(page.entries.steps).toEqual([1]);
});

test("gives an overlay's entry back when it unmounts without having closed", async () => {
  const { page, detach } = openedOverlay();

  detach();
  await settle();

  expect(page.entries.steps).toEqual([1]);
});

test("gives no entry back when the page going back is what closes an overlay", async () => {
  const { page } = openedOverlay();

  page.goBack();
  await settle();

  expect(page.entries.steps).toEqual([]);
});

test("holds a new entry at once for an overlay that stays open when the page goes back, so Back again stays on the page", () => {
  const { overlays, page } = openedOverlay(false);

  page.goBack();

  expect(page.entries.pushed).toBe(2);
  expect(overlays.willTakeBack()).toBe(true);
});

test("takes a new entry for an overlay reopened while it was still closing, once the old one is given back", async () => {
  const { overlays, page, startClosing, reopen } = openedOverlay();

  startClosing();
  await settle();
  reopen();
  await settle();
  const pushedBeforeStepLanded = page.entries.pushed;
  page.goBack();
  await settle();

  expect([pushedBeforeStepLanded, page.entries.pushed]).toEqual([1, 2]);
  expect(overlays.willTakeBack()).toBe(true);
});

test("gives the entry of an overlay reopened while it was closing back again when it closes again", async () => {
  const { page, startClosing, reopen } = openedOverlay();

  startClosing();
  await settle();
  reopen();
  page.goBack();
  await settle();
  startClosing();
  await settle();

  expect(page.entries.steps).toEqual([1, 1]);
});

test("must leave before a navigation the moment an overlay starts closing, and steps back once", async () => {
  const { overlays, page, startClosing } = openedOverlay();

  startClosing();
  await settle();
  const mustLeave = mustLeaveOverlaysBefore(
    navigation("goto", "/series/1"),
    overlays,
  );
  page.goBack();
  await settle();

  expect(mustLeave).toBe(true);
  expect(page.entries.steps).toEqual([1]);
});

interface Entry {
  readonly url: string;
  readonly step: number;
}

type Engine = "chromium" | "webkit";

/** A browser that lands each step back in a task of its own, at the entry it was asked for from, or as WebKit does with the newest step in place of one still on its way, and SvelteKit asking before each change of page. */
function browser(engine: Engine = "chromium") {
  const library: Entry = { url: "/", step: 0 };
  const settings: Entry = { url: "/settings", step: 1 };
  const backups: Entry = { url: "/settings/backups", step: 2 };
  const listeners = new Set<(landing: Event) => void>();
  let entries: readonly Entry[] = [library, settings, backups];
  let at = 2;
  let pageAt = backups;
  let queued: readonly number[] = [];
  const here = (): Entry => entries[at] ?? library;
  let stepsAsked: readonly number[] = [];
  const headed = (): number =>
    engine === "webkit" ? at : (queued.at(-1) ?? at);
  const step = (by: number): void => {
    stepsAsked = [...stepsAsked, by];
    const target = headed() + by;
    if (target >= 0 && target < entries.length) {
      queued = engine === "webkit" ? [target] : [...queued, target];
    }
  };
  const history: PageHistory = {
    push: () => {
      const entry = here();
      entries = [...entries.slice(0, at + 1), entry];
      at += 1;
      const level = at;
      return {
        isOnPage: () => here() === entry,
        isReached: () => at >= level,
        returnToPage: () => {
          step(level - 1 - at);
        },
      };
    },
    back: (steps) => {
      step(-steps);
    },
    isStepping: () => queued.length > 0,
    onBack: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const delays = fakeDelays();
  const overlays = new OverlayBack(
    history,
    () => undefined,
    () => true,
    delays.after,
  );
  const land = (asksBeforeLeaving: boolean): boolean => {
    const [target, ...rest] = queued;
    if (target === undefined) {
      return false;
    }
    queued = rest;
    at = target;
    const landing = new Event("popstate");
    if (here() !== pageAt) {
      if (asksBeforeLeaving && overlays.keepsPageFrom(landing)) {
        step(pageAt.step - here().step);
      } else {
        pageAt = here();
      }
    }
    for (const listener of listeners) {
      listener(landing);
    }
    delays.pass(0);
    return true;
  };
  return {
    overlays,
    delays,
    pressBack: (times = 1) => {
      const stepBack = (): void => {
        step(-1);
      };
      for (let press = 0; press < times; press += 1) {
        if (!overlays.makesBackWait(stepBack)) {
          stepBack();
        }
      }
    },
    loseSteps: () => {
      queued = [];
    },
    stepsAsked: () => stepsAsked,
    landNext: async () => {
      land(true);
      await settle();
    },
    settle: async (asksBeforeLeaving = true) => {
      do {
        await settle();
      } while (land(asksBeforeLeaving));
      await settle();
    },
    page: () => pageAt.url,
    entry: () => here().url,
    overlayEntries: () => at - pageAt.step,
  };
}

function openIn(
  overlays: OverlayBack,
  { staysOpenFor = 0 }: { readonly staysOpenFor?: number } = {},
) {
  const element = document.createElement("div");
  element.dataset["state"] = "open";
  let backs = 0;
  const close = (): void => {
    element.dataset["state"] = "closed";
  };
  element.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      backs += 1;
      if (backs > staysOpenFor) {
        close();
      }
    }
  });
  closesOnBackIn(overlays)(element);
  return {
    close,
    backs: () => backs,
    isOpen: () => element.dataset["state"] === "open",
  };
}

const BUSY = { staysOpenFor: Infinity };

for (const presses of [2, 3, 4]) {
  test(`keeps a busy overlay and its page through ${String(presses)} Backs asked for before the page handles the first`, async () => {
    const at = browser();
    const dialog = openIn(at.overlays, BUSY);

    at.pressBack(presses);
    await at.settle();

    expect(dialog.isOpen()).toBe(true);
    expect([at.page(), at.entry(), at.overlayEntries()]).toEqual([
      "/settings/backups",
      "/settings/backups",
      1,
    ]);
    expect(at.overlays.willTakeBack()).toBe(true);
  });
}

test("gives back exactly the entries a busy overlay took once it ends, so one Back then leaves", async () => {
  const at = browser();
  const dialog = openIn(at.overlays, BUSY);
  at.pressBack(2);
  await at.settle();

  dialog.close();
  await at.settle();
  const entriesLeft = at.overlayEntries();
  at.pressBack();
  await at.settle();

  expect([entriesLeft, at.page()]).toEqual([0, "/settings"]);
});

test("keeps the page when an overlay that stayed open for the first of two quick Backs closes for the second", async () => {
  const at = browser();
  const search = openIn(at.overlays, { staysOpenFor: 1 });

  at.pressBack(2);
  await at.settle();

  expect([search.isOpen(), search.backs()]).toEqual([false, 2]);
  expect([at.page(), at.entry(), at.overlayEntries()]).toEqual([
    "/settings/backups",
    "/settings/backups",
    0,
  ]);
});

test("closes an overlay for the first of two quick Backs and leaves the page for the second", async () => {
  const at = browser();
  const dialog = openIn(at.overlays);

  at.pressBack(2);
  await at.settle();

  expect([dialog.isOpen(), at.page()]).toEqual([false, "/settings"]);
});

test("keeps an entry for a sheet under a busy dialog after quick Backs", async () => {
  const at = browser();
  const sheet = openIn(at.overlays);
  const dialog = openIn(at.overlays, BUSY);

  at.pressBack(2);
  await at.settle();
  const entriesWhileBusy = at.overlayEntries();
  dialog.close();
  await at.settle();
  at.pressBack();
  await at.settle();

  expect(entriesWhileBusy).toBe(2);
  expect([sheet.isOpen(), at.page(), at.overlayEntries()]).toEqual([
    false,
    "/settings/backups",
    0,
  ]);
});

test("returns to the page itself when a quick Back lands on a change of state SvelteKit starts no navigation for", async () => {
  const at = browser();
  const dialog = openIn(at.overlays, BUSY);

  at.pressBack(2);
  await at.settle(false);

  expect([dialog.isOpen(), at.entry(), at.overlayEntries()]).toEqual([
    true,
    "/settings/backups",
    1,
  ]);
});

test("gives back the entry a busy overlay takes again before a navigation that starts while its page is returned to", async () => {
  const at = browser();
  openIn(at.overlays, BUSY);
  at.pressBack(2);
  await at.landNext();
  await at.landNext();
  const landedOn = at.entry();

  const mustGiveBack = at.overlays.mustGiveBackBeforeLeaving();
  const left = at.overlays
    .giveBack()
    .then(() => [at.entry(), at.overlayEntries()]);
  await at.settle();

  expect([landedOn, mustGiveBack]).toEqual(["/settings", true]);
  expect(await left).toEqual(["/settings/backups", 0]);
});

test("takes Back again when the step that returns to the page never lands", () => {
  const delays = fakeDelays();
  const { overlays, page } = overlayBack(true, delays.after);
  const release = overlays.hold(
    () => undefined,
    undefined,
    () => true,
  );
  page.navigateAway();

  const isKept = overlays.keepsPageFrom(page.goBack());
  const whileReturning = overlays.mustGiveBackBeforeLeaving();
  release();
  const listeningWhileReturning = page.listening();
  delays.pass(GIVE_BACK_SETTLES_MS);

  expect([isKept, whileReturning]).toEqual([true, true]);
  expect(overlays.mustGiveBackBeforeLeaving()).toBe(false);
  expect([listeningWhileReturning, page.listening()]).toEqual([1, 0]);
});

test("hands the entry of an overlay that closes to one that opens at the same moment, with no step through history", async () => {
  const { overlays, page } = overlayBack();
  let closed = 0;
  const releaseMenu = overlays.hold(() => undefined);

  releaseMenu();
  overlays.hold(() => {
    closed += 1;
  });
  await settle();
  const entries = { ...page.entries };
  page.goBack();

  expect(entries).toMatchObject({ pushed: 1, backed: 0 });
  expect(closed).toBe(1);
});

test("gives back the entries of two overlays that close as one opens, and then holds one of its own", async () => {
  const at = browser();
  const releaseSheet = at.overlays.hold(() => undefined);
  const releaseMenu = at.overlays.hold(() => undefined);

  releaseMenu();
  releaseSheet();
  const dialog = openIn(at.overlays);
  await at.settle();
  const entriesHeld = at.overlayEntries();
  at.pressBack();
  await at.settle();

  expect(entriesHeld).toBe(1);
  expect([dialog.isOpen(), at.page(), at.overlayEntries()]).toEqual([
    false,
    "/settings/backups",
    0,
  ]);
});

test("will take back as soon as an overlay is open, though it waits for its entry", async () => {
  const { overlays } = overlayBack();
  const waiting = follower();
  const releaseMenu = overlays.hold(() => undefined);
  releaseMenu();
  await settle();
  const whileClosing = overlays.willTakeBack();

  overlays.hold(() => undefined, waiting);
  overlays.followBack(STARTED);

  expect([whileClosing, overlays.willTakeBack()]).toEqual([false, true]);
  expect(waiting.steps).toEqual([STARTED]);
});

async function closeMenu(at: ReturnType<typeof browser>): Promise<void> {
  openIn(at.overlays).close();
  await settle();
}

for (const engine of ["chromium", "webkit"] as const) {
  test(`closes what opened after a menu for one Back pressed while the menu's step is on its way in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);
    const dialog = openIn(at.overlays);

    at.pressBack();
    await at.settle();

    expect(dialog.backs()).toBe(1);
    expect([dialog.isOpen(), at.page(), at.overlayEntries()]).toEqual([
      false,
      "/settings/backups",
      0,
    ]);
    expect(at.stepsAsked()).toEqual([-1, -1]);
  });

  test(`closes what opened after a menu for a Back pressed before it opened in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);

    at.pressBack();
    const dialog = openIn(at.overlays);
    await at.settle();

    expect([dialog.isOpen(), at.page(), at.overlayEntries()]).toEqual([
      false,
      "/settings/backups",
      0,
    ]);
  });

  test(`closes what opened after a menu and then leaves for two Backs pressed while the menu's step is on its way in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);
    const dialog = openIn(at.overlays);

    at.pressBack(2);
    await at.settle();

    expect([dialog.isOpen(), at.page(), at.entry()]).toEqual([
      false,
      "/settings",
      "/settings",
    ]);
  });

  test(`leaves for a second Back pressed while the one that waited is on its way in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);
    const dialog = openIn(at.overlays);
    at.pressBack();
    await at.landNext();

    at.pressBack();
    await at.settle();

    expect([dialog.isOpen(), at.page()]).toEqual([false, "/settings"]);
  });

  test(`leaves the page once for one Back pressed while a menu's step is on its way and nothing opened in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);

    at.pressBack();
    await at.settle();

    expect([at.page(), at.entry()]).toEqual(["/settings", "/settings"]);
    expect(at.stepsAsked()).toEqual([-1, -1]);
  });

  test(`keeps a busy overlay and its page through two Backs that waited in ${engine}`, async () => {
    const at = browser(engine);
    await closeMenu(at);
    const dialog = openIn(at.overlays, BUSY);

    at.pressBack(2);
    await at.settle();

    expect([dialog.isOpen(), dialog.backs()]).toEqual([true, 2]);
    expect([at.page(), at.entry(), at.overlayEntries()]).toEqual([
      "/settings/backups",
      "/settings/backups",
      1,
    ]);
  });
}

test("lets a Back through at once while nothing is closing", async () => {
  const at = browser();
  const waits = [at.overlays.makesBackWait(() => undefined)];
  await closeMenu(at);
  await at.settle();
  openIn(at.overlays);

  waits.push(at.overlays.makesBackWait(() => undefined));

  expect(waits).toEqual([false, false]);
});

test("makes a Back that waited once the step it waited for is given up", async () => {
  const at = browser();
  await closeMenu(at);
  at.pressBack();
  at.loseSteps();
  await at.settle();
  const whileWaiting = at.stepsAsked();

  at.delays.pass(GIVE_BACK_SETTLES_MS);
  await at.settle();

  expect([whileWaiting, at.stepsAsked()]).toEqual([[-1], [-1, -1]]);
});

test("makes the next Back that waited when the one before it never lands, and then lets Backs through again", async () => {
  const at = browser();
  await closeMenu(at);
  at.pressBack(2);
  await at.landNext();
  at.loseSteps();
  await at.settle();

  at.delays.pass(GIVE_BACK_SETTLES_MS);
  await at.settle();

  expect(at.page()).toBe("/settings");
  expect(at.stepsAsked()).toEqual([-1, -1, -1]);
  expect(at.overlays.makesBackWait(() => undefined)).toBe(false);
});

test("counts an overlay that waits for its entry as an entry to come, and each Back that waits as one taken", async () => {
  const at = browser();
  const toCome = [at.overlays.entriesToCome()];
  await closeMenu(at);
  toCome.push(at.overlays.entriesToCome());

  const dialog = openIn(at.overlays);
  toCome.push(at.overlays.entriesToCome());
  at.pressBack();
  toCome.push(at.overlays.entriesToCome());
  at.pressBack();
  toCome.push(at.overlays.entriesToCome());
  await at.settle();
  toCome.push(at.overlays.entriesToCome());

  expect(toCome).toEqual([0, 0, 1, 0, -1, 0]);
  expect(dialog.isOpen()).toBe(false);
});

test("counts no entry to come for an overlay that has its own, was handed one or is being left", async () => {
  const { overlays } = overlayBack();
  const release = overlays.hold(() => undefined);
  const whileOpen = overlays.entriesToCome();
  release();
  overlays.hold(() => undefined);
  await settle();
  const onceHandedOver = overlays.entriesToCome();
  void overlays.giveBack();
  overlays.hold(() => undefined);
  const openedWhileLeaving = overlays.entriesToCome();
  void overlays.giveBack();

  expect([whileOpen, onceHandedOver, openedWhileLeaving]).toEqual([0, 0, 1]);
  expect(overlays.entriesToCome()).toBe(0);
});

for (const { when, landsFirst } of [
  { when: "its entry was given back", landsFirst: true },
  { when: "the step back is still on its way", landsFirst: false },
]) {
  test(`has Back close an overlay again that was left for a page called off once ${when}`, async () => {
    const at = browser();
    const search = openIn(at.overlays);
    void at.overlays.giveBack();
    if (landsFirst) {
      await at.settle();
    }

    at.overlays.holdAgain();
    await at.settle();
    const entriesHeld = at.overlayEntries();
    at.pressBack();
    await at.settle();

    expect(entriesHeld).toBe(1);
    expect(search.isOpen()).toBe(false);
    expect([at.page(), at.overlayEntries()]).toEqual(["/settings/backups", 0]);
  });
}

/** What a closing menu leaves on its way, with a Back pressed over it that counts how often it was made. */
async function backOverAClosingMenu(presses: number) {
  const delays = fakeDelays();
  const { overlays, page } = overlayBack(true, delays.after);
  const release = overlays.hold(() => undefined);
  release();
  await settle();
  const made = { backs: 0 };
  for (let press = 0; press < presses; press += 1) {
    overlays.makesBackWait(() => {
      made.backs += 1;
    });
  }
  return { overlays, page, delays, made };
}

test("has a Back that waited wait again for what closes just as its turn comes", async () => {
  const { overlays, page, delays, made } = await backOverAClosingMenu(1);
  const release = overlays.hold(() => undefined);
  page.goBack();
  release();
  await settle();

  delays.pass(0);
  const whileClosing = made.backs;
  page.goBack();
  delays.pass(0);

  expect(page.entries.steps).toEqual([1, 1]);
  expect([whileClosing, made.backs]).toEqual([0, 1]);
});

test("has a Back that waited wait for the page to come back to itself from the Back before it", async () => {
  const { page, delays, made } = await backOverAClosingMenu(2);
  page.goBack();
  delays.pass(0);
  const first = made.backs;
  page.goBack();
  page.steps(true);
  delays.pass(0);
  const whileReturning = made.backs;

  page.steps(false);
  page.goBack();
  delays.pass(0);

  expect([first, whileReturning, made.backs]).toEqual([1, 1, 2]);
});

test("makes a Back that waited for a step that never lands", async () => {
  const { page, delays, made } = await backOverAClosingMenu(1);
  page.goBack();
  page.steps(true);
  delays.pass(0);
  page.steps(false);

  delays.pass(GIVE_BACK_SETTLES_MS);
  delays.pass(0);

  expect(made.backs).toBe(1);
});

test("lets the Back after two that waited through at once, though the first closed all there was and SvelteKit starts no navigation for the second", async () => {
  const at = browser();
  await closeMenu(at);
  const dialog = openIn(at.overlays);

  at.pressBack(2);
  await at.settle(false);

  expect([dialog.isOpen(), at.page()]).toEqual([false, "/settings"]);
  expect(at.overlays.makesBackWait(() => undefined)).toBe(false);
});

for (const engine of ["chromium", "webkit"] as const) {
  test(`hands a sheet's entry over while the menu on it is still giving its own back in ${engine}`, async () => {
    const at = browser(engine);
    const sheet = openIn(at.overlays);
    await closeMenu(at);
    const dialog = openIn(at.overlays);
    sheet.close();
    await at.settle();
    const entriesHeld = at.overlayEntries();

    at.pressBack();
    await at.settle();

    expect(at.stepsAsked()).toEqual([-1, -1]);
    expect(entriesHeld).toBe(1);
    expect([dialog.isOpen(), at.page(), at.overlayEntries()]).toEqual([
      false,
      "/settings/backups",
      0,
    ]);
  });
}
