import { createContext, onMount } from "svelte";

import {
  afterNavigate,
  beforeNavigate,
  type BeforeNavigate,
  onNavigate,
} from "$app/navigation";
import { navigating, page } from "$app/state";
import type { ResolvedPathname } from "$app/types";
import { reportFailure } from "#lib/errors/report-failure.ts";

import {
  depth,
  entryStateOf,
  historySteps,
  onHistoryStep,
} from "./android-back";
import { resolvedPathOf } from "./app-path";
import { HistoryEntries } from "./history-entries";
import {
  type AfterDelay,
  type ArrivedBack,
  type HistorySteps,
  STEP_SILENCE_MS,
} from "./history-steps";
import { getLinkTaps, type LinkTap } from "./link-taps";
import {
  navigateAcrossOverlays,
  navigateByTap,
  navigateTo,
} from "./navigate-to";
import { giveBackOverlayEntries, mustLeaveOverlays } from "./overlay-back";
import { pageOpening } from "./page-opening";
import { isInAppShellAt } from "./sections";
import { type HistoryMove, moveTo } from "./up-history";

interface MoveOptions {
  readonly replace?: boolean;
}

export interface BackGuardEnvironment {
  readonly beforeNavigate: typeof beforeNavigate;
  readonly afterNavigate: typeof afterNavigate;
  readonly onNavigate: typeof onNavigate;
  readonly goto: (target: string, options?: MoveOptions) => Promise<unknown>;
  readonly gotoAcrossOverlays: (
    target: string,
    options?: MoveOptions,
  ) => Promise<unknown>;
  readonly onLinkTap: (run: (tap: LinkTap) => void) => void;
  readonly gotoByTap: (tap: LinkTap, options?: MoveOptions) => Promise<unknown>;
  readonly headedTo: () => URL | undefined;
  readonly depth: () => number;
  readonly stepBackBy: (steps: number) => void;
  readonly noteSteppingBack: (isSteppingBack: boolean) => void;
  readonly onHistoryStep: (run: (back: ArrivedBack) => void) => () => void;
  readonly steps: Pick<HistorySteps, "backs" | "isUnderWay" | "onceArrived">;
  readonly historyState: () => string;
  readonly browserAt: () => URL;
  readonly pageAt: () => URL;
  readonly after: AfterDelay;
  readonly mustLeaveOverlays: () => boolean;
  readonly leaveOverlays: () => Promise<void>;
  /** Counts a page as opening while it waits, until it is let go or Back calls it off. */
  readonly holdOpening: (calledOff: () => void) => () => void;
}

let isAppSteppingBack = false;

/** A step the app takes itself on the way to a tapped page looks like the person's Back to a page that ends something on Back. */
export function isPersonsBack(navigation: BeforeNavigate): boolean {
  return (
    navigation.type === "popstate" && navigation.delta < 0 && !isAppSteppingBack
  );
}

const BROWSER: BackGuardEnvironment = {
  beforeNavigate,
  afterNavigate,
  onNavigate,
  goto: navigateTo,
  gotoAcrossOverlays: navigateAcrossOverlays,
  onLinkTap: (run) => {
    const taps = getLinkTaps();
    onMount(() => taps.takenBy(run));
  },
  gotoByTap: navigateByTap,
  headedTo: () =>
    pageOpening.isCalledOff(navigating.to) ? undefined : navigating.to?.url,
  depth: () => depth.level,
  stepBackBy: (steps) => {
    history.go(-steps);
  },
  noteSteppingBack: (isSteppingBack) => {
    isAppSteppingBack = isSteppingBack;
  },
  onHistoryStep,
  steps: historySteps,
  historyState: () => entryStateOf(history.state),
  browserAt: () => new URL(location.href),
  pageAt: () => new URL(page.url.href),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => {
      clearTimeout(timer);
    };
  },
  mustLeaveOverlays,
  leaveOverlays: giveBackOverlayEntries,
  holdOpening: (calledOff) => pageOpening.hold(calledOff),
};

export type EntriesEnvironment = Pick<
  BackGuardEnvironment,
  "afterNavigate" | "onNavigate" | "depth"
>;

export function followHistoryEntries(
  env: EntriesEnvironment = BROWSER,
): HistoryEntries {
  const entries = new HistoryEntries(env.depth);
  env.onNavigate((navigation) => {
    entries.record(navigation);
  });
  env.afterNavigate((navigation) => {
    if (navigation.type === "enter") {
      entries.record(navigation);
    }
    entries.tellOfArrival();
  });
  return entries;
}

export interface BackGoesUp {
  readonly isPassingThrough: boolean;
  readonly isMoving: boolean;
  readonly entries: readonly string[];
  replaceWith(target: ResolvedPathname): Promise<void>;
  followLinkTo(target: ResolvedPathname): Promise<void>;
}

interface Followed {
  readonly url: URL;
  readonly go: (options?: MoveOptions) => Promise<unknown>;
  readonly backsBefore: number;
}

function isOlderThan(link: Followed, back: ArrivedBack): boolean {
  return back !== undefined && back > link.backsBefore;
}

/** Takes each tap on a link and each Back in the order they were made, so the newest of them decides where a move ends. */
export function makeBackGoUp(
  env: BackGuardEnvironment = BROWSER,
  entries: HistoryEntries = followHistoryEntries(env),
  planMove: typeof moveTo = moveTo,
): BackGoesUp {
  let isSteppingBack = false;
  let isReplacing = false;
  let isPassingThrough = false;
  let isAwaitingSteps = false;
  let settle: (() => void) | undefined;
  let waiting: Followed | undefined;
  let letGoOfWaiting = (): void => undefined;
  let didRecover = false;
  let underWay: Followed | undefined;

  function planFor({ url }: Followed): HistoryMove {
    return isInAppShellAt(url.pathname)
      ? planMove(entries.paths, url.pathname)
      : { kind: "push" };
  }

  function opensAPage(link: Followed): boolean {
    return planFor(link).kind === "push" && link.url.href !== env.pageAt().href;
  }

  function wait(link: Followed): void {
    dropWaiting();
    waiting = link;
    if (opensAPage(link)) {
      letGoOfWaiting = env.holdOpening(dropWaiting);
    }
  }

  function dropWaiting(): void {
    letGoOfWaiting();
    letGoOfWaiting = () => undefined;
    waiting = undefined;
  }

  async function move(link: Followed, options?: MoveOptions): Promise<void> {
    underWay = link;
    try {
      await link.go(options);
    } finally {
      if (underWay === link) {
        underWay = undefined;
      }
    }
  }

  /** SvelteKit names the page of a move only a moment after it was asked for, and until then that of the move before. */
  function isHeadedTo({ url }: Followed): boolean {
    return (
      env.headedTo()?.href === url.href &&
      (underWay === undefined || underWay.url.href === url.href)
    );
  }

  async function recoverFromStep(expected: string | undefined): Promise<void> {
    const here = env.browserAt();
    if (expected !== here.pathname) {
      entries.restartFrom(here.pathname);
    }
    didRecover = true;
    if (env.pageAt().pathname !== here.pathname) {
      await replaceWith(resolvedPathOf(here), env.gotoAcrossOverlays);
    }
  }

  /** SvelteKit moves nowhere for some steps, and has begun to by the next task for all the others. */
  function waitForPage(arrived: () => void): void {
    const stopListening = entries.onArrival(hasArrived);
    settle = () => {
      stopListening();
      arrived();
    };
    env.after(0, () => {
      if (env.headedTo() === undefined) {
        hasArrived();
      }
    });
  }

  function goBack(
    landsAt: number,
    expected: string | undefined,
  ): Promise<void> {
    const leftFrom = env.historyState();
    return new Promise((arrived) => {
      let stopWaiting = (): void => undefined;
      let stopListening = (): void => undefined;
      const recover = (): void => {
        stopWaiting();
        stopListening();
        recoverFromStep(expected).then(arrived, (error: unknown) => {
          arrived();
          reportFailure(error);
        });
      };
      stopWaiting = env.after(STEP_SILENCE_MS, recover);
      stopListening = env.onHistoryStep(() => {
        if (env.historyState() === leftFrom) {
          recover();
        } else if (env.depth() <= landsAt) {
          stopWaiting();
          stopListening();
          waitForPage(arrived);
        }
      });
      env.stepBackBy(env.depth() - landsAt);
    });
  }

  /** Tells whether the person's own Back went further than the move did, which then decides where to stay. */
  async function stepBack(
    landsAt: number,
    step: () => Promise<void>,
    { passesThrough }: { readonly passesThrough: boolean },
  ): Promise<{ readonly isOvertaken: boolean }> {
    let isOvertaken = false;
    const stopWatching = env.onHistoryStep((back) => {
      if (env.depth() < landsAt) {
        isOvertaken = true;
        if (waiting !== undefined && isOlderThan(waiting, back)) {
          dropWaiting();
        }
      }
    });
    isSteppingBack = true;
    isPassingThrough = passesThrough;
    env.noteSteppingBack(true);
    try {
      await step();
    } finally {
      stopWatching();
      isSteppingBack = false;
      isPassingThrough = false;
      env.noteSteppingBack(false);
    }
    return { isOvertaken };
  }

  async function replaceWith(
    target: ResolvedPathname,
    go: BackGuardEnvironment["goto"] = env.goto,
  ): Promise<void> {
    await go(target, { replace: true });
  }

  async function replaceBy(link: Followed): Promise<void> {
    isReplacing = true;
    try {
      await move(link, { replace: true });
    } finally {
      isReplacing = false;
    }
  }

  async function followWaiting(): Promise<void> {
    const link = waiting;
    dropWaiting();
    if (
      link !== undefined &&
      !isOlderThan(link, env.steps.backs) &&
      link.url.href !== env.browserAt().href
    ) {
      await take(link);
    }
  }

  function mustWait(): boolean {
    return isSteppingBack || isAwaitingSteps || env.steps.isUnderWay;
  }

  /** A Back asked for before a tap would arrive after the move the tap makes at once, and undo it. */
  async function followOnceStepsArrive(link: Followed): Promise<void> {
    wait(link);
    if (isSteppingBack || isAwaitingSteps) {
      return;
    }
    isAwaitingSteps = true;
    await new Promise<void>((arrived) => {
      env.steps.onceArrived(arrived);
    });
    isAwaitingSteps = false;
    await followWaiting();
  }

  async function reachAfterRecovering(link: Followed): Promise<void> {
    if (!didRecover) {
      return;
    }
    didRecover = false;
    if (env.pageAt().pathname !== link.url.pathname) {
      await follow(link, false);
    }
  }

  function pagesBehind(
    planned: Exclude<HistoryMove, { kind: "push" }>,
  ): number {
    return planned.kind === "back" ? planned.steps : planned.stepsBack;
  }

  async function follow(link: Followed, canRetry = true): Promise<void> {
    if (mustWait()) {
      await followOnceStepsArrive(link);
      return;
    }
    didRecover = false;
    const planned = planFor(link);
    if (planned.kind === "push") {
      await move(link);
      return;
    }
    const pages = pagesBehind(planned);
    const landsAt = entries.depthBehind(pages);
    if (landsAt < env.depth()) {
      const expected = entries.paths.at(-1 - pages);
      const { isOvertaken } = await stepBack(
        landsAt,
        () => goBack(landsAt, expected),
        { passesThrough: planned.kind === "replace" },
      );
      if (waiting !== undefined) {
        await followWaiting();
        return;
      }
      if (isOvertaken) {
        return;
      }
    }
    if (planned.kind === "replace") {
      await replaceBy(link);
    }
    if (canRetry) {
      await reachAfterRecovering(link);
    }
  }

  async function followOnceOverlaysAreLeft(link: Followed): Promise<void> {
    wait(link);
    await stepBack(entries.depthBehind(0), env.leaveOverlays, {
      passesThrough: true,
    });
    await followWaiting();
  }

  function mustLeaveOverlaysFor({ pathname }: URL): boolean {
    return (
      isInAppShellAt(pathname) &&
      env.pageAt().pathname !== pathname &&
      env.mustLeaveOverlays()
    );
  }

  async function take(link: Followed): Promise<void> {
    if (mustWait()) {
      await followOnceStepsArrive(link);
    } else if (isHeadedTo(link)) {
      return;
    } else if (mustLeaveOverlaysFor(link.url)) {
      await followOnceOverlaysAreLeft(link);
    } else {
      await follow(link);
    }
  }

  env.onLinkTap((tap) => {
    void take({
      url: tap.url,
      go: (options) => env.gotoByTap(tap, options),
      backsBefore: env.steps.backs,
    });
  });

  function hasArrived(): void {
    const settled = settle;
    settle = undefined;
    settled?.();
  }

  env.beforeNavigate(({ type, complete }) => {
    if (type === "popstate") {
      complete.then(hasArrived, hasArrived);
    }
  });

  return {
    get isPassingThrough() {
      return isPassingThrough;
    },
    get isMoving() {
      return isSteppingBack || isReplacing;
    },
    get entries() {
      return entries.paths;
    },
    replaceWith,
    followLinkTo: (target) =>
      follow({
        url: new URL(target, env.browserAt()),
        go: (options) => env.goto(target, options),
        backsBefore: env.steps.backs,
      }),
  };
}

export const [getBackGoesUp, setBackGoesUp] = createContext<BackGoesUp>();

export const [getHistoryEntries, setHistoryEntries] =
  createContext<HistoryEntries>();
