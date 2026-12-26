import { type Component, createContext, mount, unmount } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { toast } from "svelte-sonner";

import { CircleCheck } from "@lucide/svelte";

import type { Platform } from "#lib/ipc/bindings.ts";
import type { Glyph } from "#lib/page/glyph.ts";
import { currentPlatform } from "#lib/page/platform.ts";
import { m } from "#lib/paraglide/messages.js";

import { failureNotice } from "./notice-failure.ts";
import { NOTICE_WINDOW_MS } from "./notice-window.ts";
import NoticeToast from "./NoticeToast.svelte";
import { ToastBatch } from "./toast-batch.svelte";
import ToastContents from "./ToastContents.svelte";
import { SnackbarRoom } from "./toast-room";
import { NEW_UNDO_RULES, type UndoRules } from "./undo-setting.svelte";
import UndoToast from "./UndoToast.svelte";

export type NoticeTone = "plain" | "warning";

export type Politeness = "polite" | "assertive";

export type NoticeSurface = "toasts" | "infoBars";

export interface ShownNotice {
  readonly id: string;
  readonly politeness: Politeness;
  readonly mountInto: (
    target: HTMLElement,
    context: Map<unknown, unknown>,
  ) => () => void;
}

export function noticeSurfaceOn(platform: Platform): NoticeSurface {
  return platform === "windows" ? "infoBars" : "toasts";
}

export interface NoticeAction {
  readonly label: string;
  /** What a screen reader hears where the label leaves out what it acts on. */
  readonly spokenLabel?: string;
  readonly run: () => void;
}

export interface Notice {
  readonly tone: NoticeTone;
  readonly icon: Glyph;
  readonly title: string;
  readonly body?: string;
  readonly runsIntoTitle?: boolean;
  readonly detail?: string;
  readonly action?: NoticeAction;
  /** Whether a warning may go away by itself where notices wait one at a time, as it only answers a tap the person can repeat; a warning stays until closed otherwise. */
  readonly mayLapse?: boolean;
  /** Whether Needs attention lists the same problem, so a warning kept until closed may go once read where an Undo offer waits behind it. */
  readonly isInNeedsAttention?: boolean;
  readonly undoRetryExpired?: () => void;
}

export interface PageVisibility {
  readonly isHidden: () => boolean;
  readonly onChange: (listener: () => void) => void;
}

const DOCUMENT_VISIBILITY: PageVisibility = {
  isHidden: () => document.visibilityState === "hidden",
  onChange: (listener) => {
    document.addEventListener("visibilitychange", listener);
  },
};

export interface UndoOffer {
  readonly title: string;
  readonly body?: string;
  readonly runsIntoTitle?: boolean;
  readonly detail?: string;
  readonly undo: () => void;
  /** Counts its time only while the page can be seen, for a change too large to lose the way back from unseen. */
  readonly waitsWhileHidden?: boolean;
  /** Makes the change for good once it can no longer be undone. */
  readonly commit?: () => void;
  /** An earlier offer this one covers whole, whose place it takes while that one still waits to show. */
  readonly inPlaceOf?: UndoOffer;
}

export interface ToastHandle {
  readonly dismiss: () => void;
  readonly lapse: (windowMs: number) => void;
  readonly keep: () => void;
}

export { NOTICE_WINDOW_MS };
export const UNDO_WINDOW_MS = 10_000;
const MS_PER_SECOND = 1000;

interface Lapse {
  readonly windowMs: number;
  /** Whether the notice stays once its time is up, until an Undo offer waits behind it. */
  readonly staysUntilUndoWaits: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  isTimeUp: boolean;
}

interface Shown {
  readonly id: string;
  readonly toast: ToastHandle;
}

interface ShownOffer extends Shown {
  readonly offer: UndoOffer;
}

interface OfferedUndo {
  readonly offer: UndoOffer;
  /** The notices it was offered among, as Screenshot mode hides the words of those made before it turned on. */
  readonly batch: ToastBatch;
}

let toastsMade = 0;

export class Notices {
  readonly snackbarRoom = new SnackbarRoom(() => this.#isNextComing());
  #isHeld = false;
  #isUnderMenu = false;
  readonly #undoRules: () => UndoRules;
  readonly #surface: NoticeSurface;
  readonly #isScreenReaderOn: () => Promise<boolean>;
  readonly #shown = new SvelteMap<string, ShownNotice>();
  readonly #lapses = new Map<string, Lapse>();
  readonly #heldWhileHidden = new Set<string>();
  readonly #page: PageVisibility;
  readonly #noticesShown = new Map<Notice, Shown>();
  readonly #queuesOneAtATime: boolean;
  readonly #waiting: Notice[] = [];
  #untilGone: (() => Promise<void> | undefined) | undefined;
  #leaving = 0;
  /** Offers made while a notice was on screen or leaving, or others already waited, each to show for its whole time. */
  readonly #undosWaiting: OfferedUndo[] = [];
  readonly #afterClear = new Set<() => void>();
  #toastBatch = new ToastBatch();
  #undoShown: ShownOffer | undefined;
  /** The offer whose notice was just dismissed, which its Undo button does before it undoes, so the change is made for good only once that button had its say. */
  #undoSettling: ShownOffer | undefined;

  constructor(
    undoRules: () => UndoRules = () => NEW_UNDO_RULES,
    surface: NoticeSurface = noticeSurfaceOn(currentPlatform()),
    queuesOneAtATime: boolean = currentPlatform() === "android",
    isScreenReaderOn: () => Promise<boolean> = () => Promise.resolve(false),
    page: PageVisibility = DOCUMENT_VISIBILITY,
  ) {
    this.#page = page;
    page.onChange(() => {
      this.#followPageVisibility();
    });
    this.#isScreenReaderOn = isScreenReaderOn;
    this.#queuesOneAtATime = queuesOneAtATime;
    this.#undoRules = undoRules;
    this.#surface = surface;
  }

  get onScreen(): readonly ShownNotice[] {
    return [...this.#shown.values()].reverse();
  }

  #isNextComing(): boolean {
    return (
      this.#shown.size > 0 ||
      this.#waiting.length > 0 ||
      this.#undosWaiting.length > 0
    );
  }

  #releaseRoomUnlessNextIsComing(): void {
    if (!this.#isNextComing()) {
      this.snackbarRoom.release();
    }
  }

  /** The newest offer still standing, shown or waiting. */
  get undoOffer(): UndoOffer | undefined {
    return this.#undosWaiting.at(-1)?.offer ?? this.#undoShown?.offer;
  }

  get isUndoShown(): boolean {
    return this.#undoShown !== undefined;
  }

  /** Where notices show one at a time, the next comes in only once the one going has gone; `untilGone` answers undefined where nothing needs waiting for. */
  waitForExits(untilGone: () => Promise<void> | undefined): () => void {
    this.#untilGone = untilGone;
    return () => {
      if (this.#untilGone === untilGone) {
        this.#untilGone = undefined;
      }
    };
  }

  get #isAnotherAhead(): boolean {
    return (
      this.#queuesOneAtATime &&
      (this.#shown.size > 0 ||
        this.#leaving > 0 ||
        this.#undosWaiting.length > 0)
    );
  }

  show(notice: Notice): void {
    if (this.#isAnotherAhead) {
      this.#waiting.push(notice);
      return;
    }
    const shown = this.#present(
      NoticeToast,
      (toast) => ({ notice, toast }),
      notice.tone === "warning" ? "assertive" : "polite",
    );
    this.#noticesShown.set(notice, shown);
    if (this.#lapsesToFreeTheQueue(notice)) {
      this.#heldWhileHidden.add(shown.id);
      this.#setUndoWindow(shown);
    } else if (notice.undoRetryExpired !== undefined) {
      this.#setUndoWindow(shown);
    } else if (notice.tone === "plain") {
      shown.toast.lapse(NOTICE_WINDOW_MS);
    } else if (notice.isInNeedsAttention === true) {
      this.#makeWayOnceRead(shown);
    }
  }

  #makeWayOnceRead(shown: Shown): void {
    if (!this.#queuesOneAtATime) {
      return;
    }
    const rules = this.#undoRules();
    this.#heldWhileHidden.add(shown.id);
    this.#lapse(shown.id, rules.windowSeconds * MS_PER_SECOND, true);
    if (rules.waitsForScreenReader) {
      void this.#keepWhileScreenReaderIsOn(shown.toast);
    }
  }

  #letReadWarningsMakeWay(): void {
    for (const [id, lapse] of [...this.#lapses]) {
      if (lapse.isTimeUp && !this.#isPaused) {
        this.#close(id);
      }
    }
  }

  /** A warning left on screen keeps every later notice waiting where they show one at a time, Undo offers included. */
  #lapsesToFreeTheQueue(notice: Notice): boolean {
    return (
      this.#queuesOneAtATime &&
      notice.tone === "warning" &&
      notice.mayLapse === true &&
      (notice.action === undefined || notice.undoRetryExpired !== undefined)
    );
  }

  #followPageVisibility(): void {
    if (this.#leaving === 0) {
      this.#letNextIn();
    }
    for (const id of this.#heldWhileHidden) {
      const lapse = this.#lapses.get(id);
      if (lapse === undefined) {
        continue;
      }
      if (this.#page.isHidden()) {
        clearTimeout(lapse.timer);
        lapse.timer = undefined;
      } else if (!this.#isPaused) {
        this.#startLapse(id, lapse);
      }
    }
  }

  showUndoRetry(run: () => void, expired: () => void): () => void {
    let resolved = false;
    const notice: Notice = {
      ...failureNotice(m.undo_failed()),
      action: {
        label: m.undo_action(),
        run: () => {
          if (!resolved) {
            resolved = true;
            run();
          }
        },
      },
      undoRetryExpired: () => {
        if (!resolved) {
          resolved = true;
          expired();
        }
      },
    };
    this.show(notice);
    return () => {
      resolved = true;
      this.withdraw(notice);
    };
  }

  offerUndo(offer: UndoOffer): void {
    const rules = this.#undoRules();
    if (!rules.isOffered) {
      this.show({
        tone: "plain",
        icon: CircleCheck,
        title: offer.title,
        ...(offer.body === undefined ? {} : { body: offer.body }),
        ...(offer.runsIntoTitle === undefined
          ? {}
          : { runsIntoTitle: offer.runsIntoTitle }),
        ...(offer.detail === undefined ? {} : { detail: offer.detail }),
      });
      offer.commit?.();
      return;
    }
    const offered: OfferedUndo = { offer, batch: this.#toastBatch };
    const covered = this.#undosWaiting.findIndex(
      (waiting) => waiting.offer === offer.inPlaceOf,
    );
    if (covered >= 0) {
      this.#undosWaiting[covered] = offered;
      return;
    }
    const replaced =
      this.#undosWaiting.length === 0 ? this.#undoShown : undefined;
    if (!this.#isAnotherAhead) {
      replaced?.toast.dismiss();
      this.#presentUndo(offered);
      return;
    }
    this.#undosWaiting.push(offered);
    replaced?.toast.dismiss();
    this.#letReadWarningsMakeWay();
  }

  #presentUndo({ offer, batch }: OfferedUndo): void {
    const shown = this.#present(
      UndoToast,
      (toast) => ({
        batch,
        offer: {
          ...offer,
          undo: () => {
            this.#undoFrom(toast);
          },
        },
        toast,
      }),
      "polite",
    );
    this.#undoShown = { ...shown, offer };
    if (offer.waitsWhileHidden === true) {
      this.#heldWhileHidden.add(shown.id);
    }
    this.#setUndoWindow(shown);
  }

  #setUndoWindow(shown: Shown): void {
    const rules = this.#undoRules();
    shown.toast.lapse(rules.windowSeconds * MS_PER_SECOND);
    if (rules.waitsForScreenReader) {
      void this.#keepWhileScreenReaderIsOn(shown.toast);
    }
  }

  async #keepWhileScreenReaderIsOn(toast: ToastHandle): Promise<void> {
    if (await this.#isScreenReaderOn()) {
      toast.keep();
    }
  }

  /** Undoes the change named by the notice on screen, and nothing while the newest change still waits to be named there. */
  undo(): void {
    if (this.#undoShown !== undefined) {
      this.#undoFrom(this.#undoShown.toast);
    }
  }

  #undoFrom(toast: ToastHandle): void {
    const undone = [this.#undoShown, this.#undoSettling].find(
      (offered) => offered?.toast === toast,
    );
    if (undone === undefined) {
      return;
    }
    if (undone === this.#undoShown) {
      this.#undoShown = undefined;
    } else {
      this.#undoSettling = undefined;
    }
    toast.dismiss();
    undone.offer.undo();
  }

  withdraw(notice: Notice): void {
    const waitingAt = this.#waiting.indexOf(notice);
    if (waitingAt >= 0) {
      this.#waiting.splice(waitingAt, 1);
      this.#releaseRoomUnlessNextIsComing();
    }
    this.#noticesShown.get(notice)?.toast.dismiss();
  }

  onCleared(listener: () => void): () => void {
    this.#afterClear.add(listener);
    return () => {
      this.#afterClear.delete(listener);
    };
  }

  clearForScreenshotMode(): void {
    const kept = new Set<string>();
    if (this.#undoShown !== undefined) {
      kept.add(this.#undoShown.id);
    }
    for (const [notice, shown] of this.#noticesShown) {
      if (notice.undoRetryExpired !== undefined) {
        kept.add(shown.id);
      }
    }
    const waiting = this.#waiting.filter(
      (notice) => notice.undoRetryExpired !== undefined,
    );
    this.#waiting.splice(0, this.#waiting.length, ...waiting);
    this.#releaseRoomUnlessNextIsComing();
    this.#toastBatch.clear(kept);
    this.#toastBatch = new ToastBatch();
    for (const id of [...this.#shown.keys()]) {
      if (!kept.has(id)) {
        this.#close(id);
      }
    }
    for (const listener of this.#afterClear) {
      listener();
    }
  }

  hold(): void {
    if (!this.#undoRules().holdsWhileHoveredOrFocused) {
      return;
    }
    this.#isHeld = true;
    this.#stopLapses();
  }

  release(): void {
    if (!this.#isHeld) {
      return;
    }
    this.#isHeld = false;
    this.#startLapsesUnlessPaused();
  }

  /** Stops every notice's time while a menu lies over them, whatever the reader chose for holding a notice themselves; the function it answers gives each its whole time again. */
  waitUnderMenu(): () => void {
    this.#isUnderMenu = true;
    this.#stopLapses();
    return () => {
      this.#isUnderMenu = false;
      this.#startLapsesUnlessPaused();
    };
  }

  get #isPaused(): boolean {
    return this.#isHeld || this.#isUnderMenu;
  }

  #stopLapses(): void {
    for (const lapse of this.#lapses.values()) {
      clearTimeout(lapse.timer);
      lapse.timer = undefined;
    }
  }

  #startLapsesUnlessPaused(): void {
    if (this.#isPaused) {
      return;
    }
    for (const [id, lapse] of this.#lapses) {
      this.#startLapse(id, lapse);
    }
  }

  present<Props extends Record<string, unknown>>(
    content: Component<Props>,
    propsFor: (toast: ToastHandle) => Props,
    politeness: Politeness,
    { isInNeedsAttention = false }: Pick<Notice, "isInNeedsAttention"> = {},
  ): ToastHandle {
    const shown = this.#present(content, propsFor, politeness);
    if (isInNeedsAttention) {
      this.#makeWayOnceRead(shown);
    }
    return shown.toast;
  }

  #present<Props extends Record<string, unknown>>(
    content: Component<Props>,
    propsFor: (toast: ToastHandle) => Props,
    politeness: Politeness,
  ): Shown {
    toastsMade += 1;
    const id = `notice-${String(toastsMade)}`;
    let isDismissed = false;
    const handle: ToastHandle = {
      dismiss: () => {
        if (isDismissed) {
          return;
        }
        isDismissed = true;
        this.#close(id);
      },
      keep: () => {
        clearTimeout(this.#lapses.get(id)?.timer);
        this.#lapses.delete(id);
      },
      lapse: (windowMs) => {
        this.#lapse(id, windowMs);
      },
    };
    const props = propsFor(handle);
    this.#shown.set(id, {
      id,
      politeness,
      mountInto: (target, context) => {
        const mounted = mount(content, { target, props, context });
        return () => {
          void unmount(mounted);
        };
      },
    });
    if (this.#surface === "toasts") {
      toast.custom(ToastContents<Props>, {
        id,
        duration: Number.POSITIVE_INFINITY,
        componentProps: { id, content, props, batch: this.#toastBatch },
        important: politeness === "assertive",
        onDismiss: () => {
          this.#forget(id);
        },
      });
    }
    return { id, toast: handle };
  }

  #lapse(id: string, windowMs: number, staysUntilUndoWaits = false): void {
    const lapse: Lapse = {
      windowMs,
      staysUntilUndoWaits,
      timer: undefined,
      isTimeUp: false,
    };
    this.#lapses.set(id, lapse);
    if (!this.#isPaused) {
      this.#startLapse(id, lapse);
    }
  }

  #startLapse(id: string, lapse: Lapse): void {
    clearTimeout(lapse.timer);
    lapse.isTimeUp = false;
    if (this.#heldWhileHidden.has(id) && this.#page.isHidden()) {
      lapse.timer = undefined;
      return;
    }
    lapse.timer = setTimeout(() => {
      if (lapse.staysUntilUndoWaits && this.#undosWaiting.length === 0) {
        lapse.isTimeUp = true;
        return;
      }
      this.#close(id);
    }, lapse.windowMs);
  }

  #close(id: string): void {
    this.#forget(id);
    this.#takeAway(id);
  }

  #takeAway(id: string): void {
    if (this.#surface === "toasts") {
      toast.dismiss(id);
    }
  }

  #letNextInOnceGone(): void {
    const gone = this.#queuesOneAtATime ? this.#untilGone?.() : undefined;
    if (gone === undefined) {
      if (this.#leaving === 0) {
        this.#letNextIn();
      }
      return;
    }
    this.#leaving += 1;
    const letIn = (): void => {
      this.#leaving -= 1;
      if (this.#leaving === 0) {
        this.#letNextIn();
      }
    };
    void gone.then(letIn, letIn);
  }

  /** Lets the next notice in, but no waiting Undo offer while the page is hidden, where its time would run out unseen. */
  #letNextIn(): void {
    if (this.#shown.size > 0) {
      return;
    }
    if (this.#undosWaiting.length > 0 && this.#page.isHidden()) {
      return;
    }
    const offered = this.#undosWaiting.shift();
    if (offered !== undefined) {
      this.#presentUndo(offered);
      return;
    }
    const next = this.#waiting.shift();
    if (next !== undefined) {
      this.show(next);
    }
  }

  #forget(id: string): void {
    if (!this.#shown.delete(id)) {
      return;
    }
    clearTimeout(this.#lapses.get(id)?.timer);
    this.#lapses.delete(id);
    this.#heldWhileHidden.delete(id);
    for (const [notice, shown] of this.#noticesShown) {
      if (shown.id === id) {
        this.#noticesShown.delete(notice);
        if (notice.undoRetryExpired !== undefined) {
          queueMicrotask(notice.undoRetryExpired);
        }
      }
    }
    const undoShown = this.#undoShown;
    if (undoShown?.id === id) {
      this.#undoShown = undefined;
      this.#undoSettling?.offer.commit?.();
      this.#undoSettling = undoShown;
      queueMicrotask(() => {
        if (this.#undoSettling === undoShown) {
          this.#undoSettling = undefined;
          undoShown.offer.commit?.();
        }
      });
    }
    this.#releaseRoomUnlessNextIsComing();
    this.#letNextInOnceGone();
  }
}

export const [getNotices, setNotices] = createContext<Notices>();
