import { afterNavigate } from "$app/navigation";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

import {
  type ArrivedBack,
  HistorySteps,
  type WaitingBack,
} from "./history-steps";
import { isLeavingGuarded } from "./leave-guard";
import { pageOpening } from "./page-opening";
import { TouchesHeard } from "./touches-heard";

type AfterEachNavigation = (listener: () => void) => void;

const FOLLOWS_HISTORY_FOR_BACK = {
  android: true,
  ios: false,
  linux: false,
  macos: false,
  windows: false,
} satisfies Record<Platform, boolean>;

const SHELL_BRIDGE = "__TAURI_INTERNALS__";

export function followsHistoryForBack(platform: Platform): boolean {
  return FOLLOWS_HISTORY_FOR_BACK[platform];
}

const DEPTH_KEY = "omnileafBackDepth";

type StampedState = Record<typeof DEPTH_KEY, unknown>;

function isStamped(state: unknown): state is StampedState {
  return typeof state === "object" && state !== null && DEPTH_KEY in state;
}

function depthOf(state: unknown): number {
  const depth = isStamped(state) ? state[DEPTH_KEY] : 0;
  return typeof depth === "number" ? depth : 0;
}

function withDepth(state: unknown, depth: number): object {
  return typeof state === "object" && state !== null
    ? { ...state, [DEPTH_KEY]: depth }
    : { [DEPTH_KEY]: depth };
}

export function entryStateOf(state: unknown): string {
  if (!isStamped(state)) {
    return JSON.stringify(state);
  }
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(state).filter(([key]) => key !== DEPTH_KEY),
    ),
  );
}

/** A popstate says where history arrived but not how many entries it crossed, so each pushed entry carries its own depth. */
export class BackDepth {
  #at: number;

  constructor(loadedOn: unknown = null) {
    this.#at = depthOf(loadedOn);
  }

  get canGoBack(): boolean {
    return this.#at > 0;
  }

  get level(): number {
    return this.#at;
  }

  push(state: unknown): object {
    this.#at += 1;
    return withDepth(state, this.#at);
  }

  replace(state: unknown): object {
    return withDepth(state, this.#at);
  }

  arriveAt(state: unknown): void {
    this.#at = depthOf(state);
  }
}

export const depth = new BackDepth(history.state);

declare global {
  interface Window {
    __omnileafStepBack?: () => boolean;
    __omnileafTakesBack?: () => boolean;
    __omnileafHasHeardTouch?: (touchedAt: number) => boolean;
  }
}

export const historySteps = new HistorySteps(
  () => depth.level,
  (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => {
      clearTimeout(timer);
    };
  },
);

const stepListeners = new Set<(back: ArrivedBack) => void>();

/** A browser may let a whole navigation finish between two listeners of one popstate, and hears the window's in the order they were added, so each step is told on by the listener that was there before SvelteKit's. */
export function onHistoryStep(run: (back: ArrivedBack) => void): () => void {
  stepListeners.add(run);
  return () => {
    stepListeners.delete(run);
  };
}

/** What is open over the page, which may have history in the middle of a change when a Back is pressed. */
export interface OpenOverPage {
  /** Takes a Back to make later and answers true, or answers false for one to make at once. */
  makesBackWait(back: () => void): boolean;
  /** How many entries history is about to be given, less the Backs that wait to take one. */
  entriesToCome(): number;
  /** Whether Back closes something open rather than leaving the page. */
  willTakeBack(): boolean;
  /** Has Back close what was left for another page, which is still open when that page was called off. */
  holdAgain(): void;
}

const NOTHING_OPEN: OpenOverPage = {
  makesBackWait: () => false,
  entriesToCome: () => 0,
  willTakeBack: () => false,
  holdAgain: () => undefined,
};

let openOverPage = NOTHING_OPEN;

/** Lets what is open over the page make a Back wait until history stands where it can take it, until it is let go. */
export function letBacksWaitFor(open: OpenOverPage): () => void {
  openOverPage = open;
  return () => {
    openOverPage = NOTHING_OPEN;
  };
}

/** Android's system Back is a `history.back()` in the page, while the app's own steps are each a `history.go()`. */
function countStepsAsked(): void {
  const back = history.back.bind(history);
  const forward = history.forward.bind(history);
  const go = history.go.bind(history);
  history.back = () => {
    let waited: WaitingBack | undefined;
    const stepBack = (): void => {
      historySteps.ask(-1, { isPersonsBack: true, waited });
      back();
    };
    if (openOverPage.makesBackWait(stepBack)) {
      waited = historySteps.countWaitingBack();
    } else {
      stepBack();
    }
  };
  history.forward = () => {
    historySteps.ask(1, { isPersonsBack: false });
    forward();
  };
  history.go = (delta = 0) => {
    historySteps.ask(delta, { isPersonsBack: false });
    go(delta);
  };
}

/** Android's WebView keeps no entry for a `pushState`, so the page counts the entries it pushes itself. */
function countEntriesPushed(): void {
  const pushState = history.pushState.bind(history);
  const replaceState = history.replaceState.bind(history);
  history.pushState = (
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) => {
    pushState(depth.push(data), unused, url);
    tellAndroidHowFarBack();
  };
  history.replaceState = (
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) => {
    replaceState(depth.replace(data), unused, url);
  };
  addEventListener("popstate", () => {
    depth.arriveAt(history.state);
    const back = historySteps.arrive();
    tellAndroidHowFarBack();
    for (const run of stepListeners) {
      run(back);
    }
  });
}

/** Whether Android has to ask the page about a Back, which it closes the app for by itself otherwise. */
export function takesBack(): boolean {
  return depth.canGoBack || isLeavingGuarded() || pageOpening.isUnderWay;
}

/** Tauri's bridge exists only inside the app's own shell, so a page in a plain browser has no command to call. */
export function tellAndroidHowFarBack(): void {
  if (SHELL_BRIDGE in window) {
    void commands.followBackHistory(takesBack());
  }
}

/** Back pressed while a page is on its way keeps the page it was asked for on, unless something opened over that one since. */
function callsOffOpening(): boolean {
  return (
    !openOverPage.willTakeBack() &&
    pageOpening.callOff(() => {
      openOverPage.holdAgain();
      tellAndroidHowFarBack();
    })
  );
}

/** Answers Android's Back from the page's own count, since a busy page or screen can take any length of time over the step itself. A Back too many is left at that while what is shown may stay open, as the app would close with it. */
export function stepBack(): boolean {
  if (callsOffOpening()) {
    return true;
  }
  if (!historySteps.canStepBack(openOverPage.entriesToCome())) {
    return isLeavingGuarded();
  }
  history.back();
  return true;
}

countEntriesPushed();
countStepsAsked();
window.__omnileafStepBack = stepBack;
window.__omnileafTakesBack = takesBack;
const touchesHeard = new TouchesHeard();
window.__omnileafHasHeardTouch = (touchedAt) => touchesHeard.has(touchedAt);

export function followHistoryForBack(
  platform: () => Platform,
  afterEachNavigation: AfterEachNavigation = afterNavigate,
  follow: () => Promise<unknown> = () =>
    commands.followBackHistory(takesBack()),
): void {
  afterEachNavigation(() => {
    if (followsHistoryForBack(platform())) {
      void follow();
    }
  });
}
