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

import { depth, entryStateOf, onHistoryStep } from "./android-back";
import { resolvedPathOf } from "./app-path";
import { HistoryEntries } from "./history-entries";
import { getLinkTaps, type LinkTap } from "./link-taps";
import {
  navigateAcrossOverlays,
  navigateByTap,
  navigateTo,
} from "./navigate-to";
import { giveBackOverlayEntries, mustLeaveOverlays } from "./overlay-back";
import { isInAppShellAt } from "./sections";
import { type HistoryMove, moveTo } from "./up-history";

/** How long to wait for a step back to produce a popstate at all before looking where the browser is; a step SvelteKit will ignore is told from its popstate at once. */
export const STEP_BACK_SILENCE_MS = 500;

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
  readonly onHistoryStep: (run: () => void) => () => void;
  readonly historyState: () => string;
  readonly browserAt: () => URL;
  readonly pageAt: () => URL;
  readonly after: (ms: number, run: () => void) => () => void;
  readonly mustLeaveOverlays: () => boolean;
  readonly leaveOverlays: () => Promise<void>;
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
  headedTo: () => navigating.to?.url,
  depth: () => depth.level,
  stepBackBy: (steps) => {
    history.go(-steps);
  },
  noteSteppingBack: (isSteppingBack) => {
    isAppSteppingBack = isSteppingBack;
  },
  onHistoryStep,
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
}

/** Takes each tap on a link and each Back in the order they were made, so the newest of them decides where a move ends. */
export function makeBackGoUp(
  env: BackGuardEnvironment = BROWSER,
  entries: HistoryEntries = followHistoryEntries(env),
): BackGoesUp {
  let isSteppingBack = false;
  let isReplacing = false;
  let isPassingThrough = false;
  let settle: (() => void) | undefined;
  let waiting: Followed | undefined;
  let didRecover = false;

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
      stopWaiting = env.after(STEP_BACK_SILENCE_MS, recover);
      stopListening = env.onHistoryStep(() => {
        if (env.historyState() === leftFrom) {
          recover();
        } else if (env.depth() <= landsAt) {
          stopWaiting();
          stopListening();
          settle = arrived;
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
    const stopWatching = env.onHistoryStep(() => {
      if (env.depth() < landsAt) {
        isOvertaken = true;
        waiting = undefined;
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
      await link.go({ replace: true });
    } finally {
      isReplacing = false;
    }
  }

  async function followWaiting(): Promise<void> {
    const link = waiting;
    waiting = undefined;
    if (link !== undefined && link.url.href !== env.browserAt().href) {
      await follow(link);
    }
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
    if (isSteppingBack) {
      waiting = link;
      return;
    }
    const planned: HistoryMove = isInAppShellAt(link.url.pathname)
      ? moveTo(entries.paths, link.url.pathname)
      : { kind: "push" };
    if (planned.kind === "push") {
      await link.go();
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
    waiting = link;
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

  env.onLinkTap((tap) => {
    const link: Followed = {
      url: tap.url,
      go: (options) => env.gotoByTap(tap, options),
    };
    if (isSteppingBack) {
      waiting = link;
    } else if (env.headedTo()?.href === tap.url.href) {
      return;
    } else if (mustLeaveOverlaysFor(tap.url)) {
      void followOnceOverlaysAreLeft(link);
    } else {
      void follow(link);
    }
  });

  function hasArrived(): void {
    settle?.();
    settle = undefined;
  }

  env.beforeNavigate(({ type, complete }) => {
    if (type === "popstate") {
      complete.then(hasArrived, hasArrived);
    }
  });

  env.afterNavigate(hasArrived);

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
      }),
  };
}

export const [getBackGoesUp, setBackGoesUp] = createContext<BackGoesUp>();

export const [getHistoryEntries, setHistoryEntries] =
  createContext<HistoryEntries>();
