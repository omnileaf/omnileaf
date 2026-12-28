import { onNavigate, type OnNavigate } from "$app/navigation";
import { navigating } from "$app/state";
import { reportFailure } from "#lib/errors/report-failure.ts";

import { navigationStartedTo, stayOnPage } from "./navigate-to";

export type LoadingPage = NonNullable<OnNavigate["to"]>;

export interface OpeningEnvironment {
  /** The page on its way that history has yet to get an entry for, if one is. */
  readonly loading: () => LoadingPage | undefined;
  /** Keeps the page shown, and tells once it has. */
  readonly stayHere: (stayed: () => void) => void;
  readonly stepBack: () => void;
}

const OPENS_A_PAGE: ReadonlySet<string | null> = new Set(["goto", "link"]);

const SVELTEKIT: OpeningEnvironment = {
  loading: () => {
    const { to, type } = navigating;
    return to !== null &&
      OPENS_A_PAGE.has(type) &&
      to.url.href !== location.href &&
      navigationStartedTo(to.url)?.options?.replace !== true
      ? to
      : undefined;
  },
  stayHere: (stayed) => {
    stayOnPage().then(stayed).catch(reportFailure);
  },
  stepBack: () => {
    history.go(-1);
  },
};

/** The page a tap has asked for, from the tap until history has an entry for it to go back from. */
export class PageOpening {
  readonly #env: OpeningEnvironment;
  #held: readonly (() => void)[] = [];
  #calledOff: LoadingPage | undefined;

  constructor(env: OpeningEnvironment = SVELTEKIT) {
    this.#env = env;
  }

  get isUnderWay(): boolean {
    return this.#held.length > 0 || this.#loading !== undefined;
  }

  get #loading(): LoadingPage | undefined {
    const loading = this.#env.loading();
    return this.isCalledOff(loading) ? undefined : loading;
  }

  /** Whether a page still named as on its way is one that was called off a moment ago. */
  isCalledOff(loading: LoadingPage | null | undefined): boolean {
    return loading === this.#calledOff;
  }

  /** Counts a page as opening while it waits to be asked for, until it is let go. */
  hold(calledOff: () => void): () => void {
    const held = (): void => {
      calledOff();
    };
    this.#held = [...this.#held, held];
    return () => {
      this.#held = this.#held.filter((one) => one !== held);
    };
  }

  /** Keeps the page the tap was made on, and answers whether there was one opening to call off. */
  callOff(stayed: () => void): boolean {
    const held = this.#held;
    const loading = this.#loading;
    if (held.length === 0 && loading === undefined) {
      return false;
    }
    this.#held = [];
    for (const calledOff of held) {
      calledOff();
    }
    if (loading === undefined) {
      stayed();
    } else {
      this.#calledOff = loading;
      this.#env.stayHere(stayed);
    }
    return true;
  }

  /** A page may have finished loading just as it was called off, and is stepped back from then. */
  opened(opened: LoadingPage | null): void {
    if (opened !== null && opened === this.#calledOff) {
      this.#calledOff = undefined;
      this.#env.stepBack();
    }
  }
}

export const pageOpening = new PageOpening();

export function followPageOpenings(): void {
  onNavigate(({ to }) => {
    pageOpening.opened(to);
  });
}
