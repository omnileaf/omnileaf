import { afterNavigate } from "$app/navigation";
import { commands, type Platform } from "#lib/ipc/bindings.ts";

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
    __omnileafLastStepBack?: number;
  }
}

const stepListeners = new Set<() => void>();

/** A browser may let a whole navigation finish between two listeners of one popstate, and hears the window's in the order they were added, so each step is told on by the listener that was there before SvelteKit's. */
export function onHistoryStep(run: () => void): () => void {
  stepListeners.add(run);
  return () => {
    stepListeners.delete(run);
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
    window.__omnileafLastStepBack = Date.now();
    depth.arriveAt(history.state);
    tellAndroidHowFarBack();
    for (const run of stepListeners) {
      run();
    }
  });
}

/** Tauri's bridge exists only inside the app's own shell, so a page in a plain browser has no command to call. */
export function tellAndroidHowFarBack(): void {
  if (SHELL_BRIDGE in window) {
    void commands.followBackHistory(depth.canGoBack);
  }
}

countEntriesPushed();

export function followHistoryForBack(
  platform: () => Platform,
  afterEachNavigation: AfterEachNavigation = afterNavigate,
  follow: () => Promise<unknown> = () =>
    commands.followBackHistory(depth.canGoBack),
): void {
  afterEachNavigation(() => {
    if (followsHistoryForBack(platform())) {
      void follow();
    }
  });
}
