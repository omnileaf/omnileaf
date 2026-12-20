import type { CommandActivity } from "#lib/ipc/ipc-activity.ts";
import type { ScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";

import { settledForCapture } from "./capture-settle.ts";
import { blankTypedText } from "./typed-text.ts";
import type {
  CaptureEnvironment,
  CaptureFailure,
  CapturePreparation,
  CaptureRefusal,
} from "./report-capture.svelte.ts";

/** Long enough for a slow phone to read the library again in Screenshot mode; a screen still loading after it is refused rather than pictured. */
const CAPTURE_SETTLE_MS = 4000;

export interface CaptureSources {
  readonly mode: Pick<
    ScreenshotMode,
    "isOn" | "holdForReport" | "reportMaskIsReady"
  >;
  readonly commands: CommandActivity;
  /** Starts listening for the library to change and answers once the listener is in place, with the way to stop it. */
  listenForLibraryChanges(heard: () => void): Promise<() => void>;
  goTo(path: string): Promise<void>;
  goToReport(): Promise<void>;
  sayRefused(refusal: CaptureRefusal): void;
  /** True while a picker or file manager the app opened may be in front of it. */
  isOwnScreenOpen(): boolean;
}

/** Anything opened over the screen: a picture would show it, and closing it for the person would lose what they opened it for. */
const OVERLAYS = "[role='dialog'], [role='alertdialog'], dialog[open]";
/** A list or menu is opened over the screen only when it floats, or when a button has popped it out; a search field's list of results sits on the page and is part of it. */
const POP_OUTS = "[role='menu'], [role='listbox']";
const FLOATING = "[data-bits-floating-content-wrapper]";
const OWN_LAYERS =
  "dialog[data-report-capture], [data-report-capture-hidden], [data-notice-region]";

function isPoppedOut(list: Element, document: Document): boolean {
  if (list.closest(FLOATING) !== null) {
    return true;
  }
  return (
    list.id !== "" &&
    [
      ...document.querySelectorAll(
        "[aria-expanded='true'][aria-controls]:not([role='combobox'])",
      ),
    ].some((control) =>
      control.getAttribute("aria-controls")?.split(/\s+/u).includes(list.id),
    )
  );
}

function isShown(element: Element): boolean {
  return (
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden"
  );
}

export function captureRefusal(document: Document): CaptureRefusal | undefined {
  const opened = [
    ...document.querySelectorAll(OVERLAYS),
    ...[...document.querySelectorAll(POP_OUTS)].filter((list) =>
      isPoppedOut(list, document),
    ),
  ];
  const isOverlayOpen = opened.some(
    (overlay) => overlay.closest(OWN_LAYERS) === null && isShown(overlay),
  );
  if (isOverlayOpen) {
    return "overlay";
  }
  if (
    document.querySelector("[data-report-capture-refuses='editing']") !== null
  ) {
    return "editing";
  }
  return keepsChanging(document) ? "changing" : undefined;
}

/** Part of a screen that changes on its own, as a folder being counted does, marks itself, so the screen is refused rather than waited on or pictured half-updated. */
const CHANGING = "[data-report-capture-changing]";

function keepsChanging(document: Document): boolean {
  return [...document.querySelectorAll(CHANGING)].some(
    (part) => part.closest(OWN_LAYERS) === null && isShown(part),
  );
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

function finishAnimations(): void {
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getComputedTiming().iterations !== Infinity) {
      animation.finish();
    }
  }
}

/** The capture's own frame and controls and the hidden notices change on their own; any other change after blanking means the page is no longer the one checked. */
const IGNORED_CHANGES =
  "dialog[data-report-capture], [data-report-capture-hidden], [data-notice-region]";

/** A screen reader's live line (visually hidden, a pixel square) can change without anything in the picture changing. */
function isDrawn(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  return (
    width > 1 && height > 1 && getComputedStyle(element).visibility !== "hidden"
  );
}

function changesThePicture(record: MutationRecord): boolean {
  const target =
    record.target instanceof Element
      ? record.target
      : record.target.parentElement;
  return (
    target !== null &&
    target.closest(IGNORED_CHANGES) === null &&
    isDrawn(target)
  );
}

function preparation(sources: CaptureSources): CapturePreparation {
  let release = (): void => undefined;
  let stopListening = (): void => undefined;
  let showTypedText = (): void => undefined;
  let watcher: MutationObserver | undefined;
  let isDisturbed = false;
  let failure: CaptureFailure | undefined;
  return {
    ready: async () => {
      if (!sources.commands.startAfresh()) {
        failure = "unavailable";
        return false;
      }
      let libraryRefreshed: Promise<void> | undefined;
      if (!sources.mode.isOn) {
        let heard = (): void => undefined;
        libraryRefreshed = new Promise((resolve) => {
          heard = resolve;
        });
        try {
          stopListening = await sources.listenForLibraryChanges(() => {
            heard();
          });
        } catch {
          return false;
        }
      }
      release = sources.mode.holdForReport();
      const settled = await settledForCapture(
        {
          maskIsReady: () => sources.mode.reportMaskIsReady(),
          libraryRefreshed,
          pendingCommands: () =>
            sources.commands.isCounting ? sources.commands.pending : 1,
          standInsAnswered: () => standInNumbers.isSettled,
          standInsFailed: () => standInNumbers.hasFailed,
          nextFrame,
          finishAnimations,
        },
        CAPTURE_SETTLE_MS,
      );
      if (settled !== "settled") {
        failure = settled;
        return false;
      }
      if (keepsChanging(document)) {
        failure = "changing";
        return false;
      }
      const early = blankTypedText(document);
      showTypedText = () => {
        early.show();
      };
      watcher = new MutationObserver((records) => {
        if (records.some(changesThePicture)) {
          isDisturbed = true;
        }
      });
      watcher.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      await nextFrame();
      const late = blankTypedText(document);
      showTypedText = () => {
        early.show();
        late.show();
      };
      if (late.count > 0 || isDisturbed) {
        failure = "changing";
        return false;
      }
      return true;
    },
    isUndisturbed: () => !isDisturbed,
    failure: () => failure,
    release: () => {
      watcher?.disconnect();
      showTypedText();
      stopListening();
      release();
    },
  };
}

export function captureEnvironment(
  sources: CaptureSources,
): CaptureEnvironment {
  return {
    refusal: () =>
      sources.isOwnScreenOpen() ? "overlay" : captureRefusal(document),
    sayRefused: (refusal) => {
      sources.sayRefused(refusal);
    },
    goTo: (path) => sources.goTo(path),
    goToReport: () => sources.goToReport(),
    prepareCapture: () => preparation(sources),
  };
}
