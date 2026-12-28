import type { AfterNavigate, BeforeNavigate } from "$app/navigation";
import { expect, test } from "vitest";

import type { LinkTap } from "./link-taps";
import { addPage } from "./up-history";
import {
  type BackGuardEnvironment,
  followHistoryEntries,
  makeBackGoUp,
} from "./back-goes-up";
import {
  type AfterDelay,
  type ArrivedBack,
  HistorySteps,
  STEP_SILENCE_MS,
} from "./history-steps";
import { PageOpening } from "./page-opening";

type Registered<T> = (navigation: T) => void;

interface Entry {
  path: string;
  state: string;
  depth: number;
}

interface Overlays {
  holds: boolean;
  leave: () => Promise<void>;
}

const APP = "https://app.test";
const SLOW_NAVIGATION_MS = 2000;

class FakeBrowser {
  #entries: Entry[] = [{ path: "/", state: "s0", depth: 0 }];
  #at = 0;
  #shown = "/";
  #states = 0;
  #now = 0;
  #timers: { due: number; run: () => void; isCancelled: boolean }[] = [];
  #after: Registered<AfterNavigate>[] = [];
  #on: Registered<AfterNavigate>[] = [];
  #before: Registered<BeforeNavigate>[] = [];
  #popstates: ((back: ArrivedBack) => void)[] = [];
  #asked: number[] = [];
  readonly #delay: AfterDelay = (ms, run) => {
    const timer = { due: this.#now + ms, run, isCancelled: false };
    this.#timers.push(timer);
    return () => {
      timer.isCancelled = true;
    };
  };
  readonly #steps = new HistorySteps(
    () => this.#entries[this.#at]?.depth ?? 0,
    this.#delay,
  );
  holdsSteps = false;
  /** SvelteKit asks nobody before a move that begins while another is under way. */
  isMovingAlready = false;
  showsNothingNew = false;
  readonly gone: string[] = [];
  readonly acrossOverlays: string[] = [];
  #takesTap: ((tap: LinkTap) => void) | undefined;
  #stepping: URL | undefined;
  #loading: { readonly target: URL; readonly arrive: () => void } | undefined;
  #heldBack: { target: string; replace: boolean } | undefined;
  ignoredLandings = 0;
  cancelsNextGoto = false;
  slowNavigations = false;
  losesStepsBack = false;
  holdsGotos = false;
  /** SvelteKit names where a move is headed a moment after it was asked for, and the move before it until then. */
  tellsOfMovesLate = false;
  #told: URL | undefined;
  isSteppingBack = false;
  readonly opening = new PageOpening({
    loading: () => undefined,
    stayHere: () => undefined,
    stepBack: () => undefined,
  });
  readonly overlays: Overlays = {
    holds: false,
    leave: () => Promise.resolve(),
  };

  readonly environment: BackGuardEnvironment = {
    beforeNavigate: (run: Registered<BeforeNavigate>) => {
      this.#before.push(run);
    },
    afterNavigate: (run: Registered<AfterNavigate>) => {
      this.#after.push(run);
    },
    onNavigate: ((run: Registered<AfterNavigate>) => {
      this.#on.push(run);
    }) as BackGuardEnvironment["onNavigate"],
    goto: (target, options) => this.#goto(target, options, false),
    gotoAcrossOverlays: (target, options) => this.#goto(target, options, true),
    onLinkTap: (run) => {
      this.#takesTap = run;
    },
    gotoByTap: ({ url }, options) => this.#goto(url.pathname, options, false),
    headedTo: () => this.#told ?? this.#stepping,
    depth: () => this.#entries[this.#at]?.depth ?? 0,
    noteSteppingBack: (isSteppingBack) => {
      this.isSteppingBack = isSteppingBack;
    },
    stepBackBy: (steps) => {
      this.#goBack(steps, { isPersonsBack: false });
    },
    steps: this.#steps,
    onHistoryStep: (run) => {
      this.#popstates.push(run);
      return () => {
        this.#popstates = this.#popstates.filter((one) => one !== run);
      };
    },
    historyState: () => this.#entries[this.#at]?.state ?? "",
    browserAt: () => new URL(`${APP}${this.#entries[this.#at]?.path ?? "/"}`),
    pageAt: () => new URL(`${APP}${this.#shown}`),
    after: this.#delay,
    mustLeaveOverlays: () => this.overlays.holds,
    leaveOverlays: () => this.overlays.leave(),
    holdOpening: (calledOff) => this.opening.hold(calledOff),
  };

  #goBack(steps: number, by: Parameters<HistorySteps["ask"]>[1]): void {
    this.#steps.ask(-steps, by);
    this.#asked.push(steps);
    if (!this.holdsSteps) {
      this.stepsArrive();
    }
  }

  get timersPending(): number {
    return this.#timers.filter((timer) => !timer.isCancelled).length;
  }

  get history(): readonly string[] {
    return this.#entries.slice(0, this.#at + 1).map(({ path }) => path);
  }

  /** Lets every step back asked for arrive, each as a popstate of its own. */
  stepsArrive(): void {
    for (const steps of this.#asked.splice(0)) {
      this.#stepBack(steps);
    }
  }

  personGoesBack(): void {
    this.#goBack(1, { isPersonsBack: true });
  }

  /** Has the person press Back while it has to wait, and answers with what asks for it once its turn comes. */
  personsBackWaits(): (steps?: number) => void {
    const waited = this.#steps.countWaitingBack();
    return (steps = 1) => {
      this.#goBack(steps, { isPersonsBack: true, waited });
    };
  }

  /** Lets the first step back asked for arrive alone. */
  stepArrives(): void {
    const [steps] = this.#asked.splice(0, 1);
    if (steps !== undefined) {
      this.#stepBack(steps);
    }
  }

  /** Lets the page a move is loading arrive. */
  loads(): void {
    const loading = this.#loading;
    this.#loading = undefined;
    this.#told = undefined;
    loading?.arrive();
  }

  /** Tells of the move before the one under way as SvelteKit does when it finishes only now. */
  settlesEarlierMove(): void {
    this.#notify("goto", this.#shown);
  }

  enter(path = "/"): void {
    this.#entries = [{ path, state: "s0", depth: 0 }];
    this.#shown = path;
    this.#notify("enter", path);
  }

  open(path: string): void {
    this.#arrive(path, "push");
  }

  showsPage(path: string): void {
    this.#shown = path;
  }

  copyEntry(): void {
    const current = this.#entries[this.#at];
    if (current === undefined) {
      return;
    }
    this.#entries = [...this.#entries.slice(0, this.#at + 1), { ...current }];
    this.#at += 1;
  }

  click(path: string): void {
    this.#takesTap?.({ url: new URL(path, APP) } as LinkTap);
  }

  reissueCancelledGoto(): Promise<void> {
    const held = this.#heldBack;
    this.#heldBack = undefined;
    if (held === undefined) {
      return Promise.resolve();
    }
    return this.#goto(held.target, { replace: held.replace }, false);
  }

  pass(ms: number): void {
    this.#now += ms;
    for (const timer of this.#timers) {
      if (!timer.isCancelled && timer.due <= this.#now) {
        timer.isCancelled = true;
        timer.run();
      }
    }
  }

  #goto(
    target: string,
    options: { readonly replace?: boolean } | undefined,
    isAcrossOverlays: boolean,
  ): Promise<void> {
    if (isAcrossOverlays) {
      this.acrossOverlays.push(target);
    }
    if (this.cancelsNextGoto) {
      this.cancelsNextGoto = false;
      this.#heldBack = { target, replace: options?.replace === true };
      return Promise.resolve();
    }
    this.gone.push(`${options?.replace === true ? "replace " : ""}${target}`);
    const how = options?.replace === true ? "replace" : "push";
    if (this.holdsGotos) {
      return new Promise((settled) => {
        this.#loading = {
          target: new URL(target, APP),
          arrive: () => {
            this.#arrive(target, how);
            settled();
          },
        };
        if (!this.tellsOfMovesLate) {
          this.#told = this.#loading.target;
        }
      });
    }
    this.#arrive(target, how);
    return Promise.resolve();
  }

  #arrive(path: string, how: "push" | "replace"): void {
    this.#states += 1;
    const depth = this.environment.depth() + (how === "push" ? 1 : 0);
    const entry = { path, state: `s${String(this.#states)}`, depth };
    if (how === "push") {
      this.#entries = [...this.#entries.slice(0, this.#at + 1), entry];
      this.#at += 1;
    } else {
      this.#entries[this.#at] = entry;
    }
    this.#shown = path;
    this.#notify("goto", path);
  }

  #stepBack(steps: number): void {
    if (this.losesStepsBack) {
      return;
    }
    this.#loading = undefined;
    this.#told = undefined;
    const savedState = this.#entries[this.#at]?.state;
    const landed = this.#entries[this.#at - steps];
    if (landed === undefined) {
      return;
    }
    this.#at -= steps;
    const isIgnored = landed.state === savedState;
    const back = this.#steps.arrive();
    for (const run of this.#popstates) {
      run(back);
    }
    if (isIgnored) {
      this.ignoredLandings += 1;
      return;
    }
    if (this.slowNavigations) {
      this.#stepping = new URL(landed.path, APP);
    }
    const completes = this.slowNavigations
      ? new Promise<void>((resolve) => {
          this.#timers.push({
            due: this.#now + SLOW_NAVIGATION_MS,
            run: () => {
              this.#stepping = undefined;
              this.#shown = landed.path;
              this.#notify("popstate", landed.path, -steps);
              resolve();
            },
            isCancelled: false,
          });
        })
      : Promise.resolve();
    for (const run of this.isMovingAlready ? [] : this.#before) {
      run({
        type: "popstate",
        complete: completes,
        cancel: () => undefined,
      } as unknown as BeforeNavigate);
    }
    if (!this.slowNavigations && !this.showsNothingNew) {
      this.#shown = landed.path;
      this.#notify("popstate", landed.path, -steps);
    }
  }

  #notify(type: string, path: string, delta = 0): void {
    const navigation = {
      type,
      delta,
      to: { url: new URL(`${APP}${path}`) },
    } as unknown as AfterNavigate;
    for (const run of this.#on) {
      run(navigation);
    }
    for (const run of this.#after) {
      run(navigation);
    }
  }
}

async function ticks(count = 40): Promise<void> {
  for (let tick = 0; tick < count; tick += 1) {
    await Promise.resolve();
  }
}

function guarded(
  firstPath = "/",
  planMove?: Parameters<typeof makeBackGoUp>[2],
) {
  const browser = new FakeBrowser();
  const guard = makeBackGoUp(browser.environment, undefined, planMove);
  browser.enter(firstPath);
  return { browser, guard };
}

test("knows the entries behind when made again from entries followed outside it, as the shell is after the reader", () => {
  const browser = new FakeBrowser();
  const entries = followHistoryEntries(browser.environment);
  makeBackGoUp(browser.environment, entries);
  browser.enter("/");
  browser.open("/series/1");
  browser.open("/read/1");

  browser.environment.stepBackBy(1);
  const madeAgain = makeBackGoUp(browser.environment, entries);

  expect(madeAgain.entries).toEqual(["/", "/series/1"]);
});

test("recovers at once from a step back onto an entry SvelteKit ignores, with no timer needed", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.copyEntry();

  void guard.followLinkTo("/");
  await ticks();

  expect(browser.ignoredLandings).toBe(1);
  expect(browser.gone).toContain("replace /");
  expect(browser.timersPending).toBe(0);
});

test("carries a link out after recovering, though the step back it planned was ignored", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.copyEntry();
  const settled = { isDone: false };

  void guard.followLinkTo("/history").then(() => {
    settled.isDone = true;
  });
  browser.click("/settings");
  await ticks();

  expect(settled.isDone).toBe(true);
  expect(browser.gone.some((target) => target.includes("/settings"))).toBe(
    true,
  );
});

test("rebuilds the guard's entries from where the browser is when it landed elsewhere", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.copyEntry();

  void guard.followLinkTo("/history");
  await ticks();

  expect(guard.entries.at(-1)).not.toBe("/series/1");
  expect(guard.entries.length).toBeLessThanOrEqual(2);
});

test("does not recover from a step back whose navigation is only slow", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.slowNavigations = true;
  const settled = { isDone: false };

  void guard.followLinkTo("/history").then(() => {
    settled.isDone = true;
  });
  browser.pass(STEP_SILENCE_MS * 2);
  await ticks();
  const whileSlow = [settled.isDone, [...browser.gone]];
  browser.pass(SLOW_NAVIGATION_MS);
  await ticks();

  expect(whileSlow).toEqual([false, []]);
  expect(settled.isDone).toBe(true);
  expect(browser.gone).toEqual([]);
});

test("settles a step back that never produces a popstate, and carries out the link queued behind it", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.losesStepsBack = true;

  void guard.followLinkTo("/history");
  browser.click("/settings");
  browser.pass(STEP_SILENCE_MS);
  await ticks();
  browser.losesStepsBack = false;
  browser.pass(STEP_SILENCE_MS);
  await ticks();

  expect(browser.gone.some((target) => target.includes("/settings"))).toBe(
    true,
  );
  expect(guard.isPassingThrough).toBe(false);
});

test("lets a step back that arrives in time settle without looking again", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");

  await guard.followLinkTo("/history");
  browser.pass(STEP_SILENCE_MS);

  expect(browser.gone).toEqual([]);
  expect(guard.entries).toEqual(["/", "/history"]);
});

test("counts as moving while it gives overlays back, queues later links, and follows the last one afterwards", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  const givenBack = { finish: (): void => undefined };
  browser.overlays.holds = true;
  browser.overlays.leave = () =>
    new Promise<void>((resolve) => {
      givenBack.finish = resolve;
    });

  browser.click("/settings");
  const whileLeaving = guard.isPassingThrough;
  browser.click("/browse");
  const goneWhileLeaving = [...browser.gone];
  browser.overlays.holds = false;
  givenBack.finish();
  await ticks();

  expect(whileLeaving).toBe(true);
  expect(goneWhileLeaving).toEqual([]);
  expect(browser.gone.some((target) => target.includes("/browse"))).toBe(true);
  expect(browser.gone.some((target) => target.includes("/settings"))).toBe(
    false,
  );
  expect(guard.isPassingThrough).toBe(false);
});

test("follows a link to its target once the overlays have been given back", async () => {
  const { browser } = guarded();
  browser.open("/history");
  browser.overlays.holds = true;

  browser.click("/settings");
  const goneAtOnce = [...browser.gone];
  browser.overlays.holds = false;
  await ticks();

  expect(goneAtOnce).toEqual([]);
  expect(browser.gone.some((target) => target.includes("/settings"))).toBe(
    true,
  );
});

test("shows the page the browser is on without being held up by an overlay that opened meanwhile", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.copyEntry();
  browser.showsPage("/settings");

  void guard.followLinkTo("/");
  await ticks();

  expect(browser.acrossOverlays).toEqual(["/history"]);
});

test("leads a page that replaced itself with its series up to the library by replacing it, not stepping out", async () => {
  const { browser, guard } = guarded("/series/1/volume/2");

  await guard.followLinkTo("/series/1");
  browser.click("/");
  await ticks();

  expect(browser.gone).toEqual(["replace /series/1", "replace /"]);
  expect(guard.entries).toEqual(["/"]);
});

test("still records a replace as one when an overlay held it back and it was issued again", async () => {
  const { browser, guard } = guarded("/series/1/volume/2");
  browser.cancelsNextGoto = true;

  await guard.followLinkTo("/series/1");
  await browser.reissueCancelledGoto();
  browser.click("/");
  await ticks();

  expect(browser.gone).toEqual(["replace /series/1", "replace /"]);
  expect(guard.entries).toEqual(["/"]);
});

test("moves to a tapped link in the task of the tap, so a Back after it is always the newer", () => {
  const { browser } = guarded();
  browser.holdsGotos = true;

  browser.click("/settings");

  expect(browser.gone).toEqual(["/settings"]);
});

test("ends beneath a section when Back overtakes the step back that a tap on it began with", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.click("/history");
  browser.personGoesBack();
  browser.stepsArrive();
  await ticks();

  expect(browser.history).toEqual(["/"]);
  expect(browser.gone).toEqual([]);
});

test("ends on the section tapped after a Back that overtook the tap before it", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.click("/history");
  browser.personGoesBack();
  browser.stepsArrive();
  browser.click("/browse");
  await ticks();

  expect(browser.history).toEqual(["/", "/browse"]);
});

test("forgets a link waiting for a step back once a later Back goes further", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.click("/settings");
  browser.click("/browse");
  browser.personGoesBack();
  browser.stepsArrive();
  await ticks();

  expect(browser.history).toEqual(["/"]);
});

test("plans the second of two taps from the entry the browser is on, though the first is still loading", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.holdsGotos = true;
  browser.click("/settings/about");
  browser.holdsGotos = false;

  browser.click("/history");
  await ticks();

  expect(browser.history).toEqual(["/", "/history"]);
});

test("goes to a page already on its way only once, however often its link is tapped", async () => {
  const { browser } = guarded();
  browser.holdsGotos = true;

  browser.click("/settings");
  browser.click("/settings");
  browser.loads();
  await ticks();

  expect(browser.gone).toEqual(["/settings"]);
  expect(browser.history).toEqual(["/", "/settings"]);
});

test("goes back to a page still loading when its link is tapped again just after another", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.holdsGotos = true;
  browser.click("/settings/about");
  browser.tellsOfMovesLate = true;

  browser.click("/settings/general");
  browser.click("/settings/about");
  browser.loads();
  await ticks();

  expect(browser.history).toEqual(["/", "/settings", "/settings/about"]);
});

test("does not go again to a section whose move was held back, though a step long before it had to recover", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.losesStepsBack = true;
  void guard.followLinkTo("/history");
  browser.click("/read/1");
  browser.pass(STEP_SILENCE_MS);
  await ticks();
  browser.losesStepsBack = false;
  browser.pass(0);
  await ticks();
  const gone = browser.gone.length;
  browser.cancelsNextGoto = true;

  browser.click("/browse");
  await ticks();

  expect(browser.gone.slice(gone)).toEqual([]);
});

test("leaves a page alone that the app itself is opening after an earlier tap", async () => {
  const { browser, guard } = guarded();
  browser.open("/settings");
  browser.holdsGotos = true;
  browser.click("/settings/about");
  browser.loads();
  await ticks();
  const gone = browser.gone.length;

  void guard.replaceWith("/settings/general");
  browser.click("/settings/general");
  browser.loads();
  await ticks();

  expect(browser.gone.slice(gone)).toEqual(["replace /settings/general"]);
});

test("waits for its own step back, though the move before it arrives first", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.click("/history");
  browser.settlesEarlierMove();
  await ticks();
  const goneBeforeTheStep = [...browser.gone];
  browser.stepsArrive();
  await ticks();

  expect(goneBeforeTheStep).toEqual([]);
  expect(browser.history).toEqual(["/", "/history"]);
});

test("steps over every entry a page added for itself on the way to a section", async () => {
  const { browser } = guarded();
  browser.open("/search");
  browser.open("/search");
  browser.open("/search");

  browser.click("/");
  await ticks();

  expect(browser.history).toEqual(["/"]);
  expect(browser.gone).toEqual([]);
});

test("still knows where it is after a Back that a tap cut short", async () => {
  const { browser } = guarded();
  browser.open("/history");
  browser.slowNavigations = true;
  browser.personGoesBack();
  browser.slowNavigations = false;

  browser.click("/settings");
  await ticks();

  expect(browser.history).toEqual(["/", "/settings"]);
});

test("says it steps back itself only until the step has arrived", async () => {
  const { browser } = guarded();
  browser.open("/history");
  browser.holdsSteps = true;

  browser.click("/");
  const during = browser.isSteppingBack;
  browser.stepsArrive();
  await ticks();

  expect(during).toBe(true);
  expect(browser.isSteppingBack).toBe(false);
});

test("ends on the page tapped just after a Back that had yet to arrive", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/general");
  browser.holdsSteps = true;

  browser.personGoesBack();
  browser.click("/history");
  const goneBeforeTheBack = [...browser.gone];
  browser.holdsSteps = false;
  browser.stepsArrive();
  browser.pass(0);
  await ticks();

  expect(goneBeforeTheBack).toEqual([]);
  expect(browser.history).toEqual(["/", "/history"]);
});

test("opens a page tapped again after a Back away from it, though it was still loading", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.holdsGotos = true;
  browser.click("/settings/about");
  browser.holdsSteps = true;

  browser.personGoesBack();
  browser.click("/settings/about");
  browser.stepsArrive();
  browser.pass(0);
  await ticks();
  browser.loads();
  await ticks();

  expect(browser.history).toEqual(["/", "/settings/about"]);
});

test("ends on the newest tap when a Back asked for between two arrives after both", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.click("/history");
  browser.personGoesBack();
  browser.click("/browse");
  browser.stepArrives();
  await ticks();
  browser.stepArrives();
  browser.pass(0);
  await ticks();

  expect(browser.history).toEqual(["/", "/browse"]);
});

test("drops a tap that waited for a Back once the person goes back again", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.open("/settings/about");
  browser.holdsSteps = true;

  browser.personGoesBack();
  browser.click("/history");
  browser.personGoesBack();
  browser.stepsArrive();
  browser.pass(0);
  await ticks();

  expect(browser.history).toEqual(["/"]);
  expect(browser.gone).toEqual([]);
});

test("follows a tap after a Back that never arrives", async () => {
  const { browser } = guarded();
  browser.open("/settings");
  browser.holdsSteps = true;

  browser.personGoesBack();
  browser.click("/settings/about");
  browser.pass(STEP_SILENCE_MS);
  browser.pass(0);
  await ticks();

  expect(browser.history).toEqual(["/", "/settings", "/settings/about"]);
});

test("ends a step back once the page is shown, though nobody was asked before it", async () => {
  const browser = new FakeBrowser();
  const entries = followHistoryEntries(browser.environment);
  const shell = {
    ...browser.environment,
    afterNavigate: () => undefined,
    onNavigate: () => undefined,
  };
  makeBackGoUp(shell, entries);
  browser.enter("/");
  browser.open("/read/1");
  browser.open("/settings/general");
  browser.isMovingAlready = true;

  browser.click("/history");
  await ticks();

  expect(browser.isSteppingBack).toBe(false);
  expect(browser.history).toEqual(["/", "/history"]);
});

test("ends a step back that SvelteKit moves nowhere for", async () => {
  const { browser } = guarded();
  browser.open("/search");
  browser.open("/search");
  browser.isMovingAlready = true;
  browser.showsNothingNew = true;

  browser.click("/browse");
  await ticks();
  const isStillSteppingBack = browser.isSteppingBack;
  browser.pass(0);
  await ticks();

  expect(isStillSteppingBack).toBe(true);
  expect(browser.isSteppingBack).toBe(false);
  expect(browser.history).toEqual(["/", "/browse"]);
});

test("goes to the page of a waiting tap once, though the step before it had to recover", async () => {
  const { browser, guard } = guarded();
  browser.open("/history");
  browser.open("/series/1");
  browser.losesStepsBack = true;
  void guard.followLinkTo("/history");
  browser.click("/settings");
  browser.pass(STEP_SILENCE_MS);
  await ticks();
  browser.losesStepsBack = false;
  browser.pass(0);
  await ticks();
  const gone = browser.gone.length;

  browser.click("/browse");
  await ticks();

  expect(browser.gone.slice(gone)).toEqual(["replace /browse"]);
});

test("adds each tapped page after the one shown where every page is kept behind it", async () => {
  const { browser } = guarded("/", addPage);
  browser.open("/read/book");

  browser.click("/");
  await ticks();

  expect(browser.history).toEqual(["/", "/read/book", "/"]);
});

test("drops a page tapped just before the person's Back where every page is kept behind it", async () => {
  const { browser } = guarded("/", addPage);
  browser.open("/read/book");
  browser.holdsGotos = true;

  browser.click("/settings");
  await ticks();
  browser.personGoesBack();
  await ticks();
  browser.loads();
  await ticks();

  expect(browser.history).toEqual(["/"]);
});

test("drops a page tapped over something open when Back calls it off before that is left", async () => {
  const { browser } = guarded();
  const left = Promise.withResolvers<undefined>();
  browser.overlays.holds = true;
  browser.overlays.leave = async () => {
    await left.promise;
    browser.overlays.holds = false;
  };

  browser.click("/series/1");
  const answer = browser.opening.callOff(() => undefined);
  left.resolve(undefined);
  await ticks();

  expect(answer).toBe(true);
  expect(browser.gone).toEqual([]);
  expect(browser.history).toEqual(["/"]);
});

test("counts a page tapped as waiting to open only until it is asked for", async () => {
  const { browser } = guarded();
  browser.overlays.holds = true;
  browser.overlays.leave = () => {
    browser.overlays.holds = false;
    return Promise.resolve();
  };

  browser.click("/series/1");
  const whileWaiting = browser.opening.isUnderWay;
  await ticks();

  expect([whileWaiting, browser.opening.isUnderWay]).toEqual([true, false]);
  expect(browser.history).toEqual(["/", "/series/1"]);
});

test("leaves a tap on a section to the Back after it, since that page takes the place of the one shown", async () => {
  const { browser } = guarded();
  browser.open("/browse");
  browser.overlays.holds = true;
  browser.overlays.leave = () => new Promise(() => undefined);

  browser.click("/history");
  await ticks();

  expect(browser.opening.isUnderWay).toBe(false);
});

test("follows a tap made after a Back that waits only once that Back has arrived", async () => {
  const { browser } = guarded();
  browser.open("/series/1");
  const askForBack = browser.personsBackWaits();

  browser.click("/history");
  await ticks();
  const whileItWaits = browser.history;
  askForBack();
  browser.pass(0);
  await ticks();

  expect(whileItWaits).toEqual(["/", "/series/1"]);
  expect(browser.history).toEqual(["/", "/history"]);
});

test("follows a tap made after two Backs that wait only once both have arrived", async () => {
  const { browser } = guarded();
  browser.open("/series/1");
  browser.copyEntry();
  const asks = [browser.personsBackWaits(), browser.personsBackWaits()];

  browser.click("/history");
  const seen: (readonly string[])[] = [];
  for (const askForBack of asks) {
    askForBack();
    browser.pass(0);
    await ticks();
    seen.push(browser.history);
  }

  expect(seen).toEqual([
    ["/", "/series/1"],
    ["/", "/history"],
  ]);
});

/** Every way a Back that waits can end, each played out with the time it takes. */
const WAYS_A_WAITING_BACK_ENDS: readonly {
  readonly how: string;
  readonly end: (
    browser: FakeBrowser,
    askForBack: (steps?: number) => void,
  ) => void;
}[] = [
  {
    how: "leaves the page",
    end: (_, askForBack) => {
      askForBack();
    },
  },
  {
    how: "closes something open on the page",
    end: (browser, askForBack) => {
      browser.copyEntry();
      askForBack();
    },
  },
  {
    how: "meets a question about leaving, which keeps the page",
    end: (browser, askForBack) => {
      browser.copyEntry();
      askForBack();
      browser.copyEntry();
    },
  },
  {
    how: "is asked for but never lands",
    end: (browser, askForBack) => {
      browser.losesStepsBack = true;
      askForBack();
      browser.losesStepsBack = false;
      browser.pass(STEP_SILENCE_MS);
    },
  },
  {
    how: "would go past the first page",
    end: (_, askForBack) => {
      askForBack(5);
    },
  },
  {
    how: "is never asked for, as what it waited for is gone",
    end: (browser) => {
      browser.pass(STEP_SILENCE_MS);
    },
  },
];

for (const { how, end } of WAYS_A_WAITING_BACK_ENDS) {
  for (const taps of ["before it ends", "after it has ended"]) {
    test(`follows a tap made ${taps} when a Back that waits ${how}`, async () => {
      const { browser } = guarded();
      browser.open("/series/1");
      const askForBack = browser.personsBackWaits();
      const tap = (): void => {
        browser.click("/settings/about");
      };

      if (taps === "before it ends") {
        tap();
      }
      end(browser, askForBack);
      browser.pass(0);
      await ticks();
      if (taps === "after it has ended") {
        tap();
      }
      await ticks();

      expect(browser.history.at(-1)).toBe("/settings/about");
      expect(browser.environment.steps.isAwaited).toBe(false);
    });
  }
}

test("follows a tap made after a second Back called off the one that waited for the first", async () => {
  const { browser } = guarded();
  browser.open("/series/1");
  const askForBack = browser.personsBackWaits();
  browser.click("/read/1");

  const isCalledOff = browser.opening.callOff(() => undefined);
  browser.click("/history");
  askForBack();
  browser.pass(0);
  await ticks();

  expect(isCalledOff).toBe(true);
  expect(browser.gone).not.toContain("/read/1");
  expect(browser.history).toEqual(["/", "/history"]);
});
