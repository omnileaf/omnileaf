import { flushSync } from "svelte";
import type { Attachment } from "svelte/attachments";

import { beforeNavigate } from "$app/navigation";
import { assertNever } from "#lib/assert-never.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";
import { currentPlatform } from "#lib/page/platform.ts";

import { resolvedPathOf } from "./app-path";
import {
  carryOnTo,
  type NavigationOptions,
  navigationStartedTo,
  optionsOfLinkClick,
  type StartedNavigation,
} from "./navigate-to";
import { isInAppShell } from "./sections";
import {
  depth,
  entryStateOf,
  followsHistoryForBack,
  historySteps,
  letBacksWaitFor,
  type OpenOverPage,
  tellAndroidHowFarBack,
} from "./android-back";
import type { BackGestureStep } from "./back-preview";
import { pageOpening } from "./page-opening";

export interface PushedEntry {
  /** Whether history stands on the page this entry was pushed on. */
  isOnPage(): boolean;
  /** Whether history stands on this entry or on one after it, so a step back can still land here. */
  isReached(): boolean;
  /** Steps history forward to where it stood before this entry was pushed. */
  returnToPage(): void;
}

export interface PageHistory {
  push(): PushedEntry;
  back(steps: number): void;
  /** Whether a step someone asked for is still to land, the page's own way back from a Back it stayed open for among them. */
  isStepping(): boolean;
  onBack(listener: (landing: Event) => void): () => void;
}

export interface BackFollower {
  follow(step: BackGestureStep): void;
  closed?(): void;
  gone?(): void;
}

export type AfterDelay = (ms: number, run: () => void) => () => void;

/** How long the entries an overlay gives back may take to be stepped back over before the count of steps still owed is dropped, since a WebView may merge steps it is asked for in one task. */
export const GIVE_BACK_SETTLES_MS = 500;

const BROWSER_DELAY: AfterDelay = (ms, run) => {
  const timer = setTimeout(run, ms);
  return () => {
    clearTimeout(timer);
  };
};

const NOT_PUSHED: PushedEntry = {
  isOnPage: () => true,
  isReached: () => false,
  returnToPage: () => undefined,
};

interface HeldEntry {
  readonly close: () => void;
  readonly follower: BackFollower | undefined;
  readonly isStillOpen: () => boolean;
  pushed: PushedEntry;
  hasStayedOpen: boolean;
  isPushed: boolean;
  isPopped: boolean;
  isGivenBack: boolean;
}

function isGiveable(entry: HeldEntry): boolean {
  return (
    entry.isPushed &&
    !entry.isPopped &&
    !entry.isGivenBack &&
    entry.pushed.isOnPage()
  );
}

/** Whether an overlay is open and has yet to get its entry, which it does once the entries before it are given back. */
function isAwaitingEntry(entry: HeldEntry): boolean {
  return !entry.isPushed && !entry.isGivenBack;
}

/** Back closes an overlay unless it says it is still open afterwards, as one busy with what it was asked to do is. */
const CLOSES = (): boolean => false;

export class OverlayBack implements OpenOverPage {
  readonly #history: PageHistory;
  readonly #tell: () => void;
  readonly #isOn: () => boolean;
  readonly #after: AfterDelay;
  #held: readonly HeldEntry[] = [];
  #following: BackFollower | undefined;
  #stepsOwed: readonly number[] = [];
  #releasedTogether: readonly HeldEntry[] = [];
  #backsWaiting: readonly (() => void)[] = [];
  #stopAwaitingBack: (() => void) | undefined;
  #waiting: readonly (() => void)[] = [];
  #lastLanding: Event | undefined;
  #keptPageFrom: Event | undefined;
  #isReturning = false;
  #stopReturning: (() => void) | undefined;
  #stopListening: (() => void) | undefined;
  #stopHealing: (() => void) | undefined;

  constructor(
    history: PageHistory,
    tell: () => void,
    isOn: () => boolean,
    after: AfterDelay = BROWSER_DELAY,
  ) {
    this.#history = history;
    this.#tell = tell;
    this.#isOn = isOn;
    this.#after = after;
  }

  /** Android only hands back to the page while its history has an entry to go back to. */
  hold(
    close: () => void,
    follower?: BackFollower,
    isStillOpen: () => boolean = CLOSES,
  ): () => void {
    if (!this.#isOn()) {
      return () => undefined;
    }
    const entry: HeldEntry = {
      close,
      follower,
      isStillOpen,
      pushed: NOT_PUSHED,
      hasStayedOpen: false,
      isPushed: false,
      isPopped: false,
      isGivenBack: false,
    };
    this.#held = [...this.#held, entry];
    this.#listen();
    if (!this.#isSettling()) {
      this.#push(entry);
    }
    return () => {
      this.#release(entry);
    };
  }

  mustGiveBackBeforeLeaving(): boolean {
    return this.#isSettling() || this.willTakeBack();
  }

  /** Answers whether a landing on another page came from a Back an overlay took and stayed open for, in which case the caller sends history back to the page it left. */
  keepsPageFrom(landing: Event): boolean {
    this.#landed(landing);
    if (landing !== this.#keptPageFrom) {
      return false;
    }
    this.#awaitReturn();
    return true;
  }

  #awaitReturn(): void {
    this.#keptPageFrom = undefined;
    this.#isReturning = true;
    this.#listen();
    this.#stopReturning?.();
    this.#stopReturning = this.#after(GIVE_BACK_SETTLES_MS, () => {
      this.#returned();
    });
  }

  followBack(step: BackGestureStep): void {
    if (step.kind === "started") {
      this.#following = this.#held.findLast(
        (entry) => isGiveable(entry) || isAwaitingEntry(entry),
      )?.follower;
    }
    this.#following?.follow(step);
    if (step.kind === "ended") {
      this.#following = undefined;
    }
  }

  willTakeBack(): boolean {
    return this.#held.some(
      (entry) => isGiveable(entry) || isAwaitingEntry(entry),
    );
  }

  /** Answers whether a Back has to wait until the entries being given back are, since until then it would step past what is open. */
  makesBackWait(back: () => void): boolean {
    if (!this.#isSettling() && !this.#hasBacksToTake()) {
      return false;
    }
    this.#backsWaiting = [...this.#backsWaiting, back];
    return true;
  }

  entriesToCome(): number {
    return (
      this.#held.filter((entry) => isAwaitingEntry(entry)).length -
      this.#backsWaiting.length
    );
  }

  holdAgain(): void {
    for (const entry of this.#held) {
      if (entry.isGivenBack) {
        entry.isGivenBack = false;
        entry.isPushed = false;
        entry.isPopped = false;
      }
    }
    if (!this.#isSettling()) {
      this.#pushWaiting();
    }
  }

  async giveBack(): Promise<void> {
    if (this.#isReturning) {
      await this.#settled();
    }
    const giveable = this.#held.filter((entry) => isGiveable(entry));
    for (const entry of this.#held) {
      entry.isGivenBack = true;
    }
    this.#stepBack(giveable.length);
    if (this.#isGivingBack()) {
      await this.#settled();
    }
  }

  /** An overlay drawn anew while the entries were on their way back holds one again, which a page left after it would step over instead of its own. */
  async leave(): Promise<void> {
    do {
      await this.giveBack();
    } while (this.mustGiveBackBeforeLeaving());
  }

  #settled(): Promise<void> {
    return new Promise((settle) => {
      this.#waiting = [...this.#waiting, settle];
    });
  }

  #listen(): void {
    this.#stopListening ??= this.#history.onBack((landing) => {
      this.#landed(landing);
    });
  }

  /** SvelteKit may ask about a landing before this page's own listener hears of it, so whichever comes first answers it. */
  #landed(landing: Event): void {
    if (landing !== this.#lastLanding) {
      this.#lastLanding = landing;
      this.#stopAwaitingBack?.();
      this.#stopAwaitingBack = undefined;
      this.#backed(landing);
      this.#takeWaitingBackSoon();
    }
  }

  #hasBacksToTake(): boolean {
    return (
      this.#backsWaiting.length > 0 || this.#stopAwaitingBack !== undefined
    );
  }

  /** A page asked about the landing that ends the wait may send history back to itself, which it has asked for by the next task. */
  #takeWaitingBackSoon(): void {
    if (this.#backsWaiting.length > 0) {
      this.#after(0, () => {
        this.#takeWaitingBack();
      });
    } else {
      this.#stopWhenIdle();
    }
  }

  /** WebKit makes one step of two asked for together, so each Back that waited is taken once the one before it has landed. */
  #takeWaitingBack(): void {
    const [back, ...later] = this.#backsWaiting;
    if (
      back === undefined ||
      this.#isSettling() ||
      this.#stopAwaitingBack !== undefined
    ) {
      return;
    }
    this.#stopAwaitingBack = this.#after(GIVE_BACK_SETTLES_MS, () => {
      this.#stopAwaitingBack = undefined;
      this.#takeWaitingBackSoon();
    });
    if (!this.#history.isStepping()) {
      this.#backsWaiting = later;
      back();
    }
  }

  #isSettling(): boolean {
    return this.#isGivingBack() || this.#isReturning;
  }

  #isGivingBack(): boolean {
    return this.#stepsOwed.length > 0 || this.#releasedTogether.length > 0;
  }

  #stepBack(steps: number): void {
    if (steps === 0) {
      return;
    }
    this.#stepsOwed = [...this.#stepsOwed, steps];
    this.#history.back(steps);
    this.#healWhenNoStepArrives();
  }

  #healWhenNoStepArrives(): void {
    this.#stopHealing?.();
    this.#stopHealing = this.#after(GIVE_BACK_SETTLES_MS, () => {
      this.#stopHealing = undefined;
      this.#stepsOwed = [];
      this.#givingBackIsDone();
    });
  }

  #givingBackIsDone(): void {
    this.#pushWaiting();
    this.#settleWaiting();
    this.#takeWaitingBackSoon();
  }

  #push(entry: HeldEntry): void {
    entry.pushed = this.#history.push();
    entry.isPushed = true;
    this.#moveDownOnto(entry);
    this.#tell();
  }

  #backed(landing: Event): void {
    if (this.#stepsOwed.length > 0) {
      this.#stepsOwed = this.#stepsOwed.slice(1);
      if (this.#stepsOwed.length === 0) {
        this.#stopHealing?.();
        this.#stopHealing = undefined;
        this.#givingBackIsDone();
      } else {
        this.#healWhenNoStepArrives();
        this.#stopWhenIdle();
      }
      return;
    }
    const top = this.#held.findLast(
      (entry) => entry.isPushed && !entry.isPopped,
    );
    if (this.#isReturning && (top?.pushed.isOnPage() ?? true)) {
      this.#returned();
      return;
    }
    if (top === undefined) {
      return;
    }
    if (top.pushed.isOnPage()) {
      this.#takeBack(top);
    } else {
      this.#takeBackFromAnotherPage(top, landing);
    }
  }

  #takeBack(top: HeldEntry): void {
    top.isPopped = true;
    this.#loseSteppedOver();
    if (this.#staysOpen(top)) {
      top.isPopped = false;
      top.isPushed = false;
    }
    this.#pushMissing();
  }

  /** Back pressed again before history had the overlay's new entry lands on the page before, though the overlay took it. */
  #takeBackFromAnotherPage(top: HeldEntry, landing: Event): void {
    const tookBackBefore = top.hasStayedOpen;
    if (this.#staysOpen(top) || tookBackBefore) {
      this.#keptPageFrom = landing;
      this.#returnWhenNoNavigationAsks(top.pushed, landing);
    } else {
      top.isPopped = true;
    }
  }

  /** SvelteKit starts no navigation for a landing that only changes the page's own state, so no caller asks whether to keep the page there. */
  #returnWhenNoNavigationAsks(from: PushedEntry, landing: Event): void {
    this.#after(0, () => {
      if (this.#keptPageFrom === landing) {
        this.#awaitReturn();
        from.returnToPage();
      }
    });
  }

  #staysOpen(entry: HeldEntry): boolean {
    entry.close();
    const isOpen =
      !entry.isGivenBack && this.#held.includes(entry) && entry.isStillOpen();
    entry.hasStayedOpen ||= isOpen;
    return isOpen;
  }

  #returned(): void {
    this.#stopReturning?.();
    this.#stopReturning = undefined;
    this.#isReturning = false;
    this.#pushMissing();
    this.#givingBackIsDone();
  }

  #pushMissing(): void {
    this.#loseSteppedOver();
    if (!this.#isSettling()) {
      this.#pushWaiting();
    }
  }

  /** Quick steps back can pass the entries of more than one overlay that is still open, and each needs one of its own again. */
  #loseSteppedOver(): void {
    for (const entry of this.#held) {
      if (isGiveable(entry) && !entry.pushed.isReached()) {
        entry.isPushed = false;
      }
    }
  }

  #settleWaiting(): void {
    const waiting = this.#waiting;
    this.#waiting = [];
    for (const settle of waiting) {
      settle();
    }
  }

  #release(entry: HeldEntry): void {
    if (isGiveable(entry)) {
      this.#moveDownOnto(entry);
      entry.isGivenBack = true;
      this.#releasedTogether = [...this.#releasedTogether, entry];
      if (this.#releasedTogether.length === 1) {
        queueMicrotask(() => {
          this.#giveBackReleased();
        });
      }
    }
    this.#held = this.#held.filter((held) => held !== entry);
    this.#stopWhenIdle();
    this.#tell();
  }

  /** Entries follow the order overlays opened in, so one that gets or gives back an entry under others leaves the topmost entry to the last of them. */
  #moveDownOnto(lower: HeldEntry): void {
    for (const above of this.#held.slice(this.#held.indexOf(lower) + 1)) {
      if (isGiveable(above)) {
        [lower.pushed, above.pushed] = [above.pushed, lower.pushed];
      }
    }
  }

  #giveBackReleased(): void {
    const released = this.#releasedTogether;
    this.#releasedTogether = [];
    if (!this.#isHandedOver(released)) {
      this.#stepBack(released.length);
    }
    if (!this.#isGivingBack()) {
      this.#givingBackIsDone();
    }
  }

  /** An overlay that opens as another closes takes its entry over, which leaves no step on its way for a Back to overtake. */
  #isHandedOver(released: readonly HeldEntry[]): boolean {
    const [closed, ...others] = released;
    const opened = this.#held.find((entry) => isAwaitingEntry(entry));
    if (closed === undefined || opened === undefined || others.length > 0) {
      return false;
    }
    opened.pushed = closed.pushed;
    opened.isPushed = true;
    return true;
  }

  #pushWaiting(): void {
    for (const entry of this.#held) {
      if (isAwaitingEntry(entry)) {
        this.#push(entry);
      }
    }
  }

  #stopWhenIdle(): void {
    if (
      this.#held.length === 0 &&
      !this.#isSettling() &&
      !this.#hasBacksToTake()
    ) {
      this.#stopListening?.();
      this.#stopListening = undefined;
    }
  }
}

const windowHistory: PageHistory = {
  push: () => {
    history.pushState(history.state, "", location.href);
    const entry = entryStateOf(history.state);
    const url = location.href;
    const level = depth.level;
    return {
      isOnPage: () =>
        location.href === url && entryStateOf(history.state) === entry,
      isReached: () => depth.level >= level,
      returnToPage: () => {
        history.go(level - 1 - depth.level);
      },
    };
  },
  back: (steps) => {
    history.go(-steps);
  },
  isStepping: () => historySteps.isUnderWay,
  onBack: (listener) => {
    addEventListener("popstate", listener);
    return () => {
      removeEventListener("popstate", listener);
    };
  },
};

const overlays = new OverlayBack(windowHistory, tellAndroidHowFarBack, () =>
  followsHistoryForBack(currentPlatform()),
);

letBacksWaitFor(overlays);

export const willOverlayTakeBack = (): boolean => overlays.willTakeBack();

export const followOverlayBack = (step: BackGestureStep): void => {
  overlays.followBack(step);
};

export const giveBackOverlayEntries = (): Promise<void> => overlays.giveBack();

export function leaveOverlaysThen(go: () => Promise<unknown>): void {
  void overlays.leave().then(go).catch(reportFailure);
}

/** Opens a page once what is open over this one is left, unless Back calls it off before. */
export function openOnceOverlaysAreLeft(open: () => Promise<unknown>): void {
  let isCalledOff = false;
  const letGo = pageOpening.hold(() => {
    isCalledOff = true;
  });
  leaveOverlaysThen(() => {
    letGo();
    return isCalledOff ? Promise.resolve() : open();
  });
}

export interface PageNavigation {
  readonly type: "enter" | "form" | "leave" | "link" | "goto" | "popstate";
  readonly event?: Event | undefined;
  readonly from: { readonly url: URL } | null;
  readonly to: {
    readonly url: URL;
    readonly route: { readonly id: string | null };
  } | null;
}

const LEAVING_TYPES: ReadonlySet<PageNavigation["type"]> = new Set([
  "link",
  "goto",
  "form",
]);

export function mustLeaveOverlaysBefore(
  navigation: PageNavigation,
  overlays: Pick<OverlayBack, "mustGiveBackBeforeLeaving">,
  started?: StartedNavigation,
): boolean {
  const { from, to } = navigation;
  if (
    started?.isAcrossOverlays === true ||
    !LEAVING_TYPES.has(navigation.type) ||
    from === null ||
    to === null ||
    from.url.pathname === to.url.pathname
  ) {
    return false;
  }
  const isGuardedLink =
    navigation.type === "link" &&
    to.route.id !== null &&
    isInAppShell(to.route.id);
  return !isGuardedLink && overlays.mustGiveBackBeforeLeaving();
}

export function optionsToCarry(
  navigation: PageNavigation,
  started: StartedNavigation | undefined,
): NavigationOptions | undefined {
  switch (navigation.type) {
    case "goto":
      return started?.options;
    case "link":
      return optionsOfLinkClick(navigation.event);
    case "enter":
    case "form":
    case "leave":
    case "popstate":
      return undefined;
    default:
      return assertNever(navigation.type);
  }
}

export const mustLeaveOverlays = (): boolean =>
  overlays.mustGiveBackBeforeLeaving();

export function giveBackOverlayEntriesBeforeLeavingPage(): void {
  beforeNavigate((navigation) => {
    const { to } = navigation;
    if (
      navigation.type === "popstate" &&
      overlays.keepsPageFrom(navigation.event)
    ) {
      navigation.cancel();
      return;
    }
    const started = to === null ? undefined : navigationStartedTo(to.url);
    if (
      to === null ||
      !mustLeaveOverlaysBefore(navigation, overlays, started)
    ) {
      return;
    }
    const carried = optionsToCarry(navigation, started);
    navigation.cancel();
    const carryOn = (): Promise<void> =>
      carryOnTo(resolvedPathOf(to.url), carried);
    if (carried?.replace === true) {
      leaveOverlaysThen(carryOn);
    } else {
      openOnceOverlaysAreLeft(carryOn);
    }
  });
}

function closeLikeEscape(element: HTMLElement): void {
  element.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
}

export function holdBack(
  close: () => void,
  follower?: BackFollower,
): () => void {
  return overlays.hold(close, follower);
}

const OPEN_STATE_ATTRIBUTE = "data-state";

/** The UI library keeps an overlay mounted through its exit animation and flips `data-state` to `closed` when the closing starts. */
const isClosing = (element: HTMLElement): boolean =>
  element.getAttribute(OPEN_STATE_ATTRIBUTE) === "closed";

export function closesOnBackIn(
  overlays: OverlayBack,
  follower?: BackFollower,
): Attachment<HTMLElement> {
  return (element) => {
    let release: (() => void) | undefined;
    let isAttached = true;
    const letGo = (): void => {
      release?.();
      release = undefined;
    };
    /** The UI library marks an overlay closed on its next update, so that update is settled before history is told whether Back closed it. */
    const closeNow = (): void => {
      closeLikeEscape(element);
      flushSync();
      if (isClosing(element)) {
        letGo();
      }
      follower?.closed?.();
    };
    const holdWhileOpen = (): void => {
      release = overlays.hold(
        closeNow,
        follower,
        () => isAttached && !isClosing(element),
      );
    };
    const followOpenState = (): void => {
      if (isClosing(element)) {
        letGo();
      } else if (release === undefined) {
        holdWhileOpen();
      }
    };
    if (!isClosing(element)) {
      holdWhileOpen();
    }
    const watching = new MutationObserver(followOpenState);
    watching.observe(element, {
      attributes: true,
      attributeFilter: [OPEN_STATE_ATTRIBUTE],
    });
    return () => {
      isAttached = false;
      watching.disconnect();
      release?.();
      follower?.gone?.();
    };
  };
}

export const closesOnBackFollowedBy = (
  follower: BackFollower,
): Attachment<HTMLElement> => closesOnBackIn(overlays, follower);

export const closesOnBack = closesOnBackIn(overlays);
