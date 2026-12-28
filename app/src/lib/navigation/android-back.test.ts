import { expect, test } from "vitest";

import type { Platform } from "#lib/ipc/bindings.ts";

import {
  BackDepth,
  entryStateOf,
  followHistoryForBack,
  historySteps,
  letBacksWaitFor,
  onHistoryStep,
  stepBack,
  takesBack,
} from "./android-back";
import { guardLeaving } from "./leave-guard";
import { pageOpening } from "./page-opening";

const ELSEWHERE: readonly Platform[] = ["ios", "linux", "macos", "windows"];

function navigations() {
  const listeners: (() => void)[] = [];
  return {
    afterEach: (listener: () => void) => {
      listeners.push(listener);
    },
    navigate: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

test("has nowhere to go back to on the screen the app opened on", () => {
  expect(new BackDepth().canGoBack).toBe(false);
});

test("counts how many entries deep the shown one is", () => {
  const depth = new BackDepth();

  depth.push(null);
  depth.push(null);
  depth.replace(null);

  expect(depth.level).toBe(2);
});

test("has somewhere to go back to once the page pushes an entry", () => {
  const depth = new BackDepth();

  depth.push(null);

  expect(depth.canGoBack).toBe(true);
});

test("has nowhere to go back to once one step goes back over every entry pushed", () => {
  const depth = new BackDepth();
  depth.push(null);
  depth.push(null);
  depth.push(null);

  depth.arriveAt(null);

  expect(depth.canGoBack).toBe(false);
});

test("still has somewhere to go back to after stepping back to an entry the page pushed", () => {
  const depth = new BackDepth();
  depth.push(null);
  const second = depth.push({ step: "second" });
  depth.push(null);

  depth.arriveAt(second);

  expect(depth.canGoBack).toBe(true);
});

test("has somewhere to go back to again once it steps forward to an entry it pushed", () => {
  const depth = new BackDepth();
  depth.push(null);
  const second = depth.push(null);
  depth.arriveAt(null);

  depth.arriveAt(second);

  expect(depth.canGoBack).toBe(true);
});

test("starts from the depth of the entry the page loads on", () => {
  const before = new BackDepth();
  before.push(null);
  before.push(null);
  const third = before.push(null);

  const reloaded = new BackDepth(third);

  expect(reloaded.canGoBack).toBe(true);
});

test("starts with nowhere to go back to on an entry it never pushed", () => {
  expect(new BackDepth({ step: "loaded" }).canGoBack).toBe(false);
});

test("keeps the entry's place when the page replaces it", () => {
  const depth = new BackDepth();
  depth.push(null);

  const replaced = depth.replace({ step: "replaced" });
  depth.push(null);
  depth.arriveAt(replaced);

  expect(depth.canGoBack).toBe(true);
});

test("keeps the state the page gives each entry", () => {
  const depth = new BackDepth();

  const pushed = depth.push({ step: "kept" });

  expect(pushed).toMatchObject({ step: "kept" });
});

test("reads two entries an overlay stacks on one page as the same entry", () => {
  const depth = new BackDepth();
  const page = depth.push({ step: "page" });

  const overlay = depth.push(page);

  expect(entryStateOf(overlay)).toBe(entryStateOf(page));
});

test("reads entries the page gave different states as different entries", () => {
  const depth = new BackDepth();

  const first = depth.push({ step: "first" });
  const second = depth.push({ step: "second" });

  expect(entryStateOf(second)).not.toBe(entryStateOf(first));
});

test("tells Android after every navigation, so its back gesture follows the page's history", () => {
  const { afterEach, navigate } = navigations();
  let told = 0;
  followHistoryForBack(
    () => "android",
    afterEach,
    () => {
      told += 1;
      return Promise.resolve(null);
    },
  );

  navigate();
  navigate();

  expect(told).toBe(2);
});

test.each(ELSEWHERE)("leaves the back gesture alone on %s", (platform) => {
  const { afterEach, navigate } = navigations();
  let told = 0;
  followHistoryForBack(
    () => platform,
    afterEach,
    () => {
      told += 1;
      return Promise.resolve(null);
    },
  );

  navigate();

  expect(told).toBe(0);
});

test("answers Android's Back at once with whether a page lies beneath, before the browser takes the step", async () => {
  const arrived = new Promise((resolve) => {
    addEventListener("popstate", resolve, { once: true });
  });
  const atTheFirst = stepBack();
  history.pushState(null, "");

  const fromThePushed = stepBack();
  const pressedAgain = stepBack();

  expect([atTheFirst, fromThePushed, pressedAgain]).toEqual([
    false,
    true,
    false,
  ]);
  await arrived;
});

test("keeps Android's Back in the app without a step while what is shown may stay open on Back", () => {
  history.replaceState(null, "");
  const backsBefore = historySteps.backs;
  const stopGuarding = guardLeaving(() => true);

  const whileGuarded = [stepBack(), stepBack()];
  stopGuarding();

  expect(whileGuarded).toEqual([true, true]);
  expect(historySteps.backs).toBe(backsBefore);
  expect(stepBack()).toBe(false);
});

test("has Android ask the page about Back while what is shown may stay open on it, though no page lies beneath", () => {
  history.replaceState(null, "");
  const stopGuarding = guardLeaving(() => true);

  const whileGuarded = takesBack();
  stopGuarding();

  expect([whileGuarded, takesBack()]).toEqual([true, false]);
});

test("answers Android's shell by the name it calls whether the page takes Back", () => {
  history.replaceState(null, "");
  const answers = [window.__omnileafTakesBack?.()];
  const letGo = pageOpening.hold(() => undefined);

  answers.push(window.__omnileafTakesBack?.());
  letGo();
  answers.push(window.__omnileafTakesBack?.());

  expect(answers).toEqual([false, true, false]);
});

test("tells Android's shell by the name it calls which touches it has heard of", () => {
  const touchedAt = Date.now();
  const hasHeard = () => window.__omnileafHasHeardTouch?.(touchedAt + 1_000);
  const before = hasHeard();

  window.dispatchEvent(new MouseEvent("click"));

  expect([before, hasHeard()]).toEqual([false, false]);
  expect(window.__omnileafHasHeardTouch?.(touchedAt)).toBe(true);
});

test("gives Android's shell its step back by the name it calls", () => {
  expect(window.__omnileafStepBack).toBe(stepBack);
});

test("tells of a history step before a router that listened first hears it, until it stops", () => {
  const heard: string[] = [];
  const router = (): void => {
    heard.push("router");
  };
  addEventListener("popstate", router);
  const stop = onHistoryStep(() => {
    heard.push("app");
  });

  dispatchEvent(new PopStateEvent("popstate"));
  stop();
  dispatchEvent(new PopStateEvent("popstate"));
  removeEventListener("popstate", router);

  expect(heard).toEqual(["app", "router", "router"]);
});

test("counts a Back that has to wait at once, and steps back only when it is let go", async () => {
  history.pushState(null, "");
  const backsBefore = historySteps.backs;
  let letGo: (() => void) | undefined;
  const stopWaiting = letBacksWaitFor({
    makesBackWait: (back) => {
      letGo = back;
      return true;
    },
    entriesToCome: () => 0,
    willTakeBack: () => false,
    holdAgain: () => undefined,
  });

  history.back();
  stopWaiting();
  const whileWaiting = {
    backs: historySteps.backs - backsBefore,
    isUnderWay: historySteps.isUnderWay,
  };
  const arrived = new Promise<number | undefined>((resolve) => {
    const stop = onHistoryStep((back) => {
      stop();
      resolve(back);
    });
  });
  letGo?.();

  expect(whileWaiting).toEqual({ backs: 1, isUnderWay: false });
  expect(await arrived).toBe(backsBefore + 1);
  expect(historySteps.backs).toBe(backsBefore + 1);
});

test("keeps Android's Back in the app while what is open waits for an entry no Back has taken yet", () => {
  history.replaceState(null, "");
  const levelsBeneath = historySteps.canStepBack(0);
  let waiting = 0;
  const stopWaiting = letBacksWaitFor({
    makesBackWait: () => {
      waiting += 1;
      return true;
    },
    entriesToCome: () => 1 - waiting,
    willTakeBack: () => true,
    holdAgain: () => undefined,
  });

  const answers = [stepBack(), stepBack()];
  stopWaiting();

  expect(levelsBeneath).toBe(false);
  expect(answers).toEqual([true, false]);
  expect(waiting).toBe(1);
});

test("takes one Back to call off a page that is opening, and has what was left for it close on Back again", () => {
  history.replaceState(null, "");
  const backsBefore = historySteps.backs;
  let heldAgain = 0;
  let calledOff = 0;
  const stopWaiting = letBacksWaitFor({
    makesBackWait: () => false,
    entriesToCome: () => 0,
    willTakeBack: () => false,
    holdAgain: () => {
      heldAgain += 1;
    },
  });
  pageOpening.hold(() => {
    calledOff += 1;
  });

  const asksThePage = takesBack();
  const answers = [stepBack(), stepBack()];
  stopWaiting();

  expect([asksThePage, takesBack()]).toEqual([true, false]);
  expect(answers).toEqual([true, false]);
  expect([calledOff, heldAgain]).toEqual([1, 1]);
  expect(historySteps.backs).toBe(backsBefore);
});

test("closes what opened over the page rather than calling off the page on its way", () => {
  history.replaceState(null, "");
  let calledOff = 0;
  const stopWaiting = letBacksWaitFor({
    makesBackWait: () => true,
    entriesToCome: () => 1,
    willTakeBack: () => true,
    holdAgain: () => undefined,
  });
  const letGo = pageOpening.hold(() => {
    calledOff += 1;
  });

  const answer = stepBack();
  stopWaiting();
  letGo();

  expect(answer).toBe(true);
  expect(calledOff).toBe(0);
});
